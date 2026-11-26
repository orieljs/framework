import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, DB, Dispatchable, Event, Mail, Mailable, MailMessage, Notification, event } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Content, type Envelope, type Application as AppContract, type Notifiable, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from '../Database/support/drivers'

const log: string[] = []

class SendReceipt extends Dispatchable implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly order = 1) {
    super()
  }
  handle() {
    log.push(`receipt ${this.order}`)
  }
}

class AlwaysAfterCommit extends Dispatchable implements ShouldQueue {
  readonly shouldQueue = true
  afterCommit = true
  handle() {
    log.push('always after')
  }
}

class NeverAfterCommit extends Dispatchable implements ShouldQueue {
  readonly shouldQueue = true
  afterCommit = false
  handle() {
    log.push('never after')
  }
}

class ReserveSeat extends Dispatchable implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly seat = 'A1') {
    super()
  }
  uniqueId() {
    return this.seat
  }
  handle() {
    log.push(`seat ${this.seat}`)
  }
}

class OrderPlaced {
  constructor(readonly order: number) {}
}

class LogOrder implements ShouldQueue {
  readonly shouldQueue = true
  handle(placed: OrderPlaced) {
    log.push(`listener ${placed.order}`)
  }
}

class OrderMail extends Mailable implements ShouldQueue {
  readonly shouldQueue = true
  override async envelope(): Promise<Envelope> {
    return { subject: 'Your order' }
  }
  override async content(): Promise<Content> {
    return { htmlString: '<p>Thanks</p>' }
  }
}

class OrderNotice extends Notification implements ShouldQueue {
  readonly shouldQueue = true
  via(_notifiable: Notifiable): string[] {
    return ['mail']
  }
  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage().subject('Order placed').line('Thanks')
  }
}

describeEachDriver('queued work and the commit', (_driver, config) => {
  /** The framework's application in a temporary folder: `sync` holds work until the commit, `plain` doesn't. */
  class AfterCommitTest extends TestCase {
    static override hooks = { beforeEach, afterEach }
    #dir = ''

    override createApplication() {
      this.#dir = mkdtempSync(join(tmpdir(), 'oriel-after-commit-'))
      return Application.configure({ basePath: this.#dir }).create()
    }

    protected override defineEnvironment(app: AppContract): void {
      const settings = app.make(ConfigRepository)
      settings.set('database.default', 'testing')
      settings.set('database.connections.testing', config())
      settings.set('database.connections.jobs', config())
      settings.set('cache.default', 'array')
      settings.set('mail.default', 'array')
      settings.set('queue.default', 'sync')
      settings.set('queue.connections.sync', { driver: 'sync', after_commit: true })
      settings.set('queue.connections.plain', { driver: 'sync' })
      settings.set('queue.connections.database', { driver: 'database', connection: 'jobs', table: 'acq_jobs', queue: 'default', retry_after: 90, after_commit: true })
    }

    override async setUp(): Promise<void> {
      await super.setUp()
      log.length = 0
      const schema = DB.connection('jobs').getSchemaBuilder()
      await schema.dropIfExists('acq_jobs')
      await schema.create('acq_jobs', (t) => {
        t.id()
        t.string('queue').index()
        t.longText('payload')
        t.unsignedTinyInteger('attempts')
        t.unsignedInteger('reserved_at').nullable()
        t.unsignedInteger('available_at')
        t.unsignedInteger('created_at')
      })
    }

    override async tearDown(): Promise<void> {
      await DB.connection('jobs').getSchemaBuilder().dropIfExists('acq_jobs')
      await super.tearDown()
      rmSync(this.#dir, { recursive: true, force: true })
    }

    sent(): unknown[] {
      return (this.app.make(MailManager).mailer('array') as unknown as { transport: { sent: unknown[] } }).transport.sent
    }
  }

  const t = AfterCommitTest.boot()
  const jobRows = async () => Number(await DB.connection('jobs').table('acq_jobs').count())

  test('a job dispatched in a transaction runs after the commit', async () => {
    await DB.transaction(async () => {
      expect(await SendReceipt.dispatch(1)).toBe('')
      log.push('inside')
    })
    expect(log).toEqual(['inside', 'receipt 1'])
    expect(await SendReceipt.dispatch(2)).toEqual(expect.any(String))
    expect(log).toEqual(['inside', 'receipt 1', 'receipt 2'])
  })

  test('a rollback drops it', async () => {
    await expect(
      DB.transaction(async () => {
        await SendReceipt.dispatch()
        throw new Error('rolled back')
      }),
    ).rejects.toThrow('rolled back')
    expect(log).toEqual([])
  })

  test('inside DB.beginTransaction() a job waits for commit(), and a rollBack() drops it', async () => {
    await DB.beginTransaction()
    await SendReceipt.dispatch(1)
    expect(log).toEqual([])
    await DB.commit()
    expect(log).toEqual(['receipt 1'])

    await DB.beginTransaction()
    await SendReceipt.dispatch(2)
    await DB.rollBack()
    expect(log).toEqual(['receipt 1'])
  })

  test(".afterCommit() defers where the connection doesn't", async () => {
    await DB.transaction(async () => {
      await SendReceipt.dispatch(1).onConnection('plain')
      await SendReceipt.dispatch(2).onConnection('plain').afterCommit()
      log.push('inside')
    })
    expect(log).toEqual(['receipt 1', 'inside', 'receipt 2'])
  })

  test('.beforeCommit() pushes at once', async () => {
    await DB.transaction(async () => {
      await SendReceipt.dispatch(1).beforeCommit()
      log.push('inside')
    })
    expect(log).toEqual(['receipt 1', 'inside'])
  })

  test("a class's afterCommit decides", async () => {
    await DB.transaction(async () => {
      await NeverAfterCommit.dispatch()
      await AlwaysAfterCommit.dispatch().onConnection('plain')
      log.push('inside')
    })
    expect(log).toEqual(['never after', 'inside', 'always after'])
  })

  test('a queued listener, mail and notification wait too', async () => {
    Event.listen(OrderPlaced, LogOrder)
    await DB.transaction(async () => {
      await event(new OrderPlaced(7))
      await Mail.to('ann@example.com').queue(new OrderMail())
      await Notification.route('mail', 'bo@example.com').notify(new OrderNotice())
      expect([log, t.sent().length]).toEqual([[], 0])
    })
    expect([log, t.sent().length]).toEqual([['listener 7'], 2])
  })

  test('the database driver inserts after the commit', async () => {
    await DB.transaction(async () => {
      await SendReceipt.dispatch().onConnection('database')
      expect(await jobRows()).toBe(0)
    })
    expect(await jobRows()).toBe(1)
  })

  test('a dispatch nobody awaited still waits for the commit', async () => {
    await DB.transaction(async () => {
      void SendReceipt.dispatch(1)
      void SendReceipt.dispatch(2).onConnection('database')
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect([log, await jobRows()]).toEqual([['receipt 1'], 1])
  })

  test("a rolled-back unique job's lock is released", async () => {
    await expect(
      DB.transaction(async () => {
        await ReserveSeat.dispatch('B2')
        throw new Error('rolled back')
      }),
    ).rejects.toThrow('rolled back')
    await ReserveSeat.dispatch('B2')
    expect(log).toEqual(['seat B2'])
  })
})
