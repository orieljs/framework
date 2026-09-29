import { NotificationDispatcher, type Application, type Notifiable, type Notification } from '@orieljs/contracts'
import { AnonymousNotifiable, NotificationFake } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class User implements Notifiable {
  constructor(readonly id: number, readonly email = `u${id}@example.com`) {}
  getKey() { return this.id }
  routeNotificationFor(channel: string) { return channel === 'mail' ? this.email : this }
  /** Like the Notifiable mixin: resolves the dispatcher on every call. */
  notify(notification: Notification, app: Application) { return app.make(NotificationDispatcher).send(this, notification) }
}

class InvoicePaid implements Notification {
  id?: string
  constructor(readonly amount = 10) {}
  via(notifiable: Notifiable) { return notifiable instanceof AnonymousNotifiable ? ['mail'] : ['mail', 'database'] }
}
class Reminder implements Notification {
  id?: string
  via() { return ['mail'] }
}

class NotificationTest extends KernelTest {
  extended: string[] = []
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.extended = []
    app.instance(NotificationDispatcher, {
      send: async () => { throw new Error('the real dispatcher must not run') },
      sendNow: async () => {},
      route: () => { throw new Error('unused') },
      extend: (channel: string) => void this.extended.push(channel),
    })
  }
}

const t = NotificationTest.boot()

describe('NotificationFake', () => {
  test('records what notify() sends, with the via() channels; models match by class and key', async () => {
    const fake = NotificationFake.fake()
    const ann = new User(1)
    await ann.notify(new InvoicePaid(30), t.app)
    fake.assertSentTo(ann, InvoicePaid)
    fake.assertSentTo(new User(1), InvoicePaid) // a re-fetched model is the same notifiable
    fake.assertSentTo(ann, InvoicePaid, (notification, channels) => notification.amount === 30 && channels.includes('database'))
    fake.assertSentTo(ann, InvoicePaid, 1)
    fake.assertSentToTimes(ann, InvoicePaid, 1)
    fake.assertNotSentTo(ann, Reminder)
    fake.assertNotSentTo(new User(2), InvoicePaid)
    fake.assertNothingSentTo(new User(2))
    fake.assertSentTimes(InvoicePaid, 1)
    fake.assertCount(1)
    expect(fake.sent(ann, InvoicePaid)[0]!.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(fake.hasSent(ann, InvoicePaid)).toBe(true)
    expect(() => fake.assertSentTo(ann, Reminder)).toThrow('The expected [Reminder] notification was not sent.')
    expect(() => fake.assertSentToTimes(ann, InvoicePaid, 2)).toThrow('Expected [InvoicePaid] to be sent 2 times, but was sent 1 times.')
    expect(() => fake.assertNotSentTo(ann, InvoicePaid)).toThrow('The unexpected [InvoicePaid] notification was sent.')
    expect(() => fake.assertNothingSent()).toThrow('Notifications were sent unexpectedly:\n\n- InvoicePaid')
    expect(() => fake.assertNothingSentTo(ann)).toThrow('Notifications were sent unexpectedly.')
  })

  test('several notifiables at once, and sendNow() with explicit channels', async () => {
    const fake = NotificationFake.fake()
    const [a, b] = [new User(1), new User(2)]
    await t.app.make(NotificationDispatcher).send([a, b], new Reminder())
    await t.app.make(NotificationDispatcher).sendNow(a, new InvoicePaid(), ['database'])
    fake.assertSentTo([a, b], Reminder)
    fake.assertSentTo(a, InvoicePaid, (_n, channels) => channels.length === 1 && channels[0] === 'database')
    fake.assertCount(3)
  })

  test('any iterable of notifiables counts as several (a Database Collection), like 07\'s toNotifiableList', async () => {
    const fake = NotificationFake.fake()
    const [a, b] = [new User(1), new User(2)]
    /** Iterable but not an array, like @orieljs/collections' Collection. */
    class Users implements Iterable<User> {
      constructor(private readonly items: User[]) {}
      [Symbol.iterator]() { return this.items[Symbol.iterator]() }
    }
    const dispatcher = t.app.make(NotificationDispatcher) as unknown as NotificationFake
    await dispatcher.send(new Users([a, b]), new Reminder())
    await dispatcher.sendNow(new Set([b]), new InvoicePaid())
    fake.assertSentTo(new Users([a, b]), Reminder)
    fake.assertSentTo(b, InvoicePaid)
    fake.assertNotSentTo(new Users([a]), InvoicePaid)
    fake.assertCount(3)
  })

  test('on-demand notifications', async () => {
    const fake = NotificationFake.fake()
    await t.app.make(NotificationDispatcher).route('mail', 'guest@example.com').notify(new InvoicePaid())
    await fake.route('mail', 'a@example.com').route('slack', '#ops').notify(new Reminder())
    fake.assertSentOnDemand(InvoicePaid)
    fake.assertSentOnDemand(InvoicePaid, (_n, channels, notifiable) => channels[0] === 'mail' && notifiable.routeNotificationFor('mail') === 'guest@example.com')
    fake.assertSentOnDemand(Reminder, 1)
    expect(() => fake.assertSentOnDemand(InvoicePaid, (_n, _c, notifiable) => notifiable.routes.has('slack'))).toThrow('was not sent on demand')
  })

  test('extend() is a no-op (the Notifications provider calls it in boot()); the next test is real again', () => {
    const fake = NotificationFake.fake()
    fake.extend('sms', () => ({ send: async () => {} }))
    expect(t.extended).toEqual([])
    fake.assertNothingSent()
    expect(fake.dispatcher).toBeDefined()
  })
})
