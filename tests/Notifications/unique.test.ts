import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AnonymousNotifiable, Application, MailMessage, Notification, Queue, SendQueuedNotifications } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Notifiable, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

/** A queued notification that must reach each recipient once per invoice. */
class InvoicePaid extends Notification implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly invoice = 7) {
    super()
  }
  uniqueId(): string {
    return String(this.invoice)
  }
  via(_notifiable: Notifiable): string[] {
    return ['mail', 'sms']
  }
  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage().subject(`Invoice ${this.invoice} paid`).line('Thanks!')
  }
}

/** Mail only, for the runs that actually deliver. */
class InvoiceMailed extends InvoicePaid {
  override via(): string[] {
    return ['mail']
  }
}

/** The framework's application in a temporary folder, with the array mailer, the array cache and the sync queue. */
class UniqueNotificationTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-notify-unique-'))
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

const t = UniqueNotificationTest.boot()

const ann = () => new AnonymousNotifiable().route('mail', 'ann@example.com').route('sms', '+441234')
const bo = () => new AnonymousNotifiable().route('mail', 'bo@example.com').route('sms', '+445678')

test('sent twice to two recipients: one job per recipient per channel, the duplicates dropped', async () => {
  const queue = Queue.fake()
  await Notification.send([ann(), bo()], new InvoicePaid())
  await Notification.send([ann(), bo()], new InvoicePaid())
  await ann().notify(new InvoicePaid())
  queue.assertPushed(SendQueuedNotifications, 4)
  await ann().notify(new InvoicePaid(8))
  queue.assertPushed(SendQueuedNotifications, 6)
})

test('on the sync queue the lock goes once the notification is sent, so it can be sent again later', async () => {
  await ann().notify(new InvoiceMailed())
  await ann().notify(new InvoiceMailed())
  expect(t.sent()).toHaveLength(2)
})
