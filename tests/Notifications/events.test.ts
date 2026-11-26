import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AnonymousNotifiable, Application, Event, Notification, NotificationFailed, NotificationSending, NotificationSent } from '@orieljs/framework'
import { ConfigRepository, NotificationDispatcher, type Application as AppContract, type Notifiable } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

const delivered: string[] = []

class Shipped extends Notification {
  via(_notifiable: Notifiable): string[] {
    return ['audit', 'sms']
  }
}

/** The framework's application in a temporary folder, with two channels of its own: `audit` and `sms`. */
class NotificationEventsTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-notification-events-'))
    return Application.configure({ basePath: this.#dir }).create()
  }

  protected override defineEnvironment(app: AppContract): void {
    app.make(ConfigRepository).set('queue.default', 'sync')
  }

  override async setUp(): Promise<void> {
    await super.setUp()
    delivered.length = 0
    const dispatcher = this.app.make(NotificationDispatcher)
    dispatcher.extend('audit', () => ({ send: async () => void delivered.push('audit') }))
    dispatcher.extend('sms', () => ({ send: async () => (delivered.push('sms'), { sid: 'SM1' }) as never }))
  }

  override async tearDown(): Promise<void> {
    await super.tearDown()
    rmSync(this.#dir, { recursive: true, force: true })
  }
}

const t = NotificationEventsTest.boot()
const onDemand = () => new AnonymousNotifiable().route('audit', 'log').route('sms', '+4712345678')

const record = () => {
  const seen: string[] = []
  Event.listen(NotificationSending, (event: NotificationSending) => void seen.push(`sending ${event.channel} ${event.notification.constructor.name}`))
  Event.listen(NotificationSent, (event: NotificationSent) => void seen.push(`sent ${event.channel} ${JSON.stringify(event.response) ?? 'undefined'}`))
  Event.listen(NotificationFailed, (event: NotificationFailed) => void seen.push(`failed ${event.channel} ${(event.data.exception as Error).message}`))
  return seen
}

test('each channel dispatches NotificationSending then NotificationSent', async () => {
  const seen = record()
  await onDemand().notify(new Shipped())
  expect(delivered).toEqual(['audit', 'sms'])
  expect(seen).toEqual(['sending audit Shipped', 'sent audit undefined', 'sending sms Shipped', 'sent sms {"sid":"SM1"}'])
})

test('a false skips that channel only', async () => {
  const seen = record()
  Event.listen(NotificationSending, (event: NotificationSending) => (event.channel === 'audit' ? false : undefined))
  await onDemand().notify(new Shipped())
  expect(delivered).toEqual(['sms'])
  expect(seen).toEqual(['sending audit Shipped', 'sending sms Shipped', 'sent sms {"sid":"SM1"}'])
})

test('a channel that throws dispatches NotificationFailed, then the error propagates', async () => {
  const seen = record()
  t.app.make(NotificationDispatcher).extend('sms', () => ({
    send: async () => {
      throw new Error('carrier down')
    },
  }))
  await expect(onDemand().notify(new Shipped())).rejects.toThrow('carrier down')
  expect(seen).toEqual(['sending audit Shipped', 'sent audit undefined', 'sending sms Shipped', 'failed sms carrier down'])
})
