import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Mail, Mailable, Queue, SendQueuedMailable } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Content, type Envelope, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

/** A queued mailable that must go out once per order: Laravel's ShouldBeUnique with uniqueId(). */
class OrderShipped extends Mailable implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly orderId: number) {
    super()
  }
  uniqueId(): string {
    return String(this.orderId)
  }
  override async envelope(): Promise<Envelope> {
    return { subject: `Order ${this.orderId} shipped` }
  }
  override async content(): Promise<Content> {
    return { htmlString: '<p>Shipped</p>' }
  }
}

/** Another mailable class with the same ids. */
class OrderDelayed extends OrderShipped {}

/** The framework's application in a temporary folder, with the array mailer, the array cache and the sync queue. */
class UniqueMailTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-mail-unique-'))
    return Application.configure({ basePath: this.#dir }).create()
  }

  protected override defineEnvironment(app: AppContract): void {
    app.make(ConfigRepository).set('mail.default', 'array')
    app.make(ConfigRepository).set('queue.default', 'sync')
    app.make(ConfigRepository).set('cache.default', 'array')
  }

  override async tearDown(): Promise<void> {
    await super.tearDown()
    rmSync(this.#dir, { recursive: true, force: true })
  }

  sent(): unknown[] {
    return (this.app.make(MailManager).mailer('array') as unknown as { transport: { sent: unknown[] } }).transport.sent
  }
}

const t = UniqueMailTest.boot()

test('a unique queued mailable is queued once while the first is pending; another id or class is queued', async () => {
  const queue = Queue.fake()
  await Mail.to('ann@example.com').send(new OrderShipped(7))
  await Mail.to('ann@example.com').send(new OrderShipped(7))
  await Mail.to('ann@example.com').queue(new OrderShipped(7))
  await Mail.to('ann@example.com').later(60, new OrderShipped(7))
  await Mail.to('ann@example.com').send(new OrderShipped(8))
  await Mail.to('ann@example.com').send(new OrderDelayed(7))
  queue.assertPushed(SendQueuedMailable, 3)
})

test('the same mail to another recipient is not a duplicate', async () => {
  const queue = Queue.fake()
  await Mail.to('ann@example.com').send(new OrderShipped(7))
  await Mail.to('bo@example.com').send(new OrderShipped(7))
  queue.assertPushed(SendQueuedMailable, 2)
})

test('the same mail to the same address with another cc or bcc is not a duplicate', async () => {
  const queue = Queue.fake()
  await Mail.to('orders@example.com').bcc('ann@example.com').send(new OrderShipped(7))
  await Mail.to('orders@example.com').bcc('ann@example.com').send(new OrderShipped(7))
  await Mail.to('orders@example.com').bcc('bo@example.com').send(new OrderShipped(7))
  queue.assertPushed(SendQueuedMailable, 2)
  await Mail.to('orders@example.com').cc('ann@example.com').send(new OrderShipped(7))
  await Mail.to('orders@example.com').cc('bo@example.com').send(new OrderShipped(7))
  queue.assertPushed(SendQueuedMailable, 4)
})

test('a long recipient list gives a short id, with no address in it', async () => {
  const queue = Queue.fake()
  const customers = Array.from({ length: 10 }, (_, n) => `customer-${n}@a-rather-long-domain.example.com`)
  await Mail.to(customers).send(new OrderShipped(7))
  const [job] = queue.pushed(SendQueuedMailable)
  const id = (job as unknown as Record<symbol, { id: string } | undefined>)[Symbol.for('oriel:bus.unique')]?.id
  expect(id).toMatch(/^7:[0-9a-f]{40}$/)
  for (const customer of customers) expect(id).not.toContain(customer)
})

test('on the sync queue the lock goes once the mail is sent, so it can be sent again later', async () => {
  await Mail.to('ann@example.com').send(new OrderShipped(7))
  await Mail.to('ann@example.com').send(new OrderShipped(7))
  expect(t.sent()).toHaveLength(2)
})

test('a queued mailable that is not unique takes no lock: it needs no cache store at all', async () => {
  t.app.make(ConfigRepository).set('cache.default', 'missing')
  class Plain extends OrderShipped {
    override uniqueId = undefined as unknown as () => string
  }
  await Mail.to('ann@example.com').send(new Plain(1))
  expect(t.sent()).toHaveLength(1)
  await expect(Mail.to('ann@example.com').send(new OrderShipped(1))).rejects.toThrow(/missing/)
})
