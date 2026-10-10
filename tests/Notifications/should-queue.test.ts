import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, MailMessage, Notification, Queue, SendQueuedNotifications } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Notifiable, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

/** Laravel's `class NewComment extends Notification implements ShouldQueue`. */
class NewComment extends Notification implements ShouldQueue {
  readonly shouldQueue = true
  constructor(readonly body = 'Nice post') {
    super()
  }
  via(_notifiable: Notifiable): string[] {
    return ['mail']
  }
  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage().subject('New comment').line(this.body)
  }
}

/** The framework's application in a temporary folder, with the array mailer and the sync queue. */
class NotifyTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-notify-queue-'))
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

const t = NotifyTest.boot()

test('a ShouldQueue notification lands on the queue: one SendQueuedNotifications job per channel, nothing sent', async () => {
  const queue = Queue.fake()
  await Notification.route('mail', 'ann@example.com').notify(new NewComment())
  queue.assertPushed(SendQueuedNotifications, 1)
  queue.assertPushed(SendQueuedNotifications, (job) => job.notification instanceof NewComment && job.channels?.[0] === 'mail')
  expect(t.sent()).toHaveLength(0)
})

test('on the sync queue the queued notification is delivered by its job', async () => {
  await Notification.route('mail', 'ann@example.com').notify(new NewComment())
  expect(t.sent()).toHaveLength(1)
})
