import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Mail, Mailable, Queue, SendQueuedMailable } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Content, type Envelope, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

/** Laravel's `class OrderShipped extends Mailable implements ShouldQueue`. */
class OrderShipped extends Mailable implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly orderId = 7) {
    super()
  }
  override async envelope(): Promise<Envelope> {
    return { subject: `Order ${this.orderId} shipped` }
  }
  override async content(): Promise<Content> {
    return { htmlString: '<p>Shipped</p>' }
  }
}

/** The framework's application in a temporary folder, with the array mailer and the sync queue. */
class MailTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-mail-queue-'))
    return Application.configure({ basePath: this.#dir }).create()
  }

  protected override defineEnvironment(app: AppContract): void {
    app.make(ConfigRepository).set('mail.default', 'array')
    app.make(ConfigRepository).set('queue.default', 'sync')
  }

  override async tearDown(): Promise<void> {
    await super.tearDown()
    rmSync(this.#dir, { recursive: true, force: true })
  }

  sent(): unknown[] {
    return (this.app.make(MailManager).mailer('array') as unknown as { transport: { sent: unknown[] } }).transport.sent
  }
}

const t = MailTest.boot()

test('send() puts a ShouldQueue mailable on the queue as SendQueuedMailable, and sends nothing', async () => {
  const queue = Queue.fake()
  await Mail.to('ann@example.com').send(new OrderShipped())
  queue.assertPushed(SendQueuedMailable, 1)
  expect(t.sent()).toHaveLength(0)
})

test('on the sync queue the queued mailable is delivered by its job', async () => {
  await Mail.to('ann@example.com').send(new OrderShipped())
  expect(t.sent()).toHaveLength(1)
})

/** The same mailable, addressed in its envelope (Mail.sendNow() has no PendingMail to give the recipient). */
class OrderShippedToAnn extends OrderShipped {
  override async envelope(): Promise<Envelope> {
    return { subject: `Order ${this.orderId} shipped`, to: ['ann@example.com'] }
  }
}

test('Mail.sendNow() sends a ShouldQueue mailable at once, and queues nothing', async () => {
  const queue = Queue.fake()
  const sent = await Mail.sendNow(new OrderShippedToAnn())
  expect(sent?.message.to).toEqual([{ address: 'ann@example.com' }])
  queue.assertNothingPushed()
  expect(t.sent()).toHaveLength(1)
})

test('Mail.to().sendNow() and Mail.mailer().sendNow() send at once too', async () => {
  const queue = Queue.fake()
  await Mail.to('bo@example.com').cc('cy@example.com').sendNow(new OrderShipped())
  await Mail.mailer('array').sendNow(new OrderShippedToAnn())
  queue.assertNothingPushed()
  expect(t.sent()).toHaveLength(2)
  expect(t.sent()[0]).toMatchObject({
    to: [{ address: 'bo@example.com' }],
    cc: [{ address: 'cy@example.com' }],
  })
})
