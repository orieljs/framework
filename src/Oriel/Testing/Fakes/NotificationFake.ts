import { randomUUID } from 'node:crypto'
import { NotificationDispatcher, type Class, type Notifiable, type Notification, type NotificationChannel } from '@orieljs/contracts'
import { assert } from '../assert'
import { bound, install, matchesAny, nameOf, type CountOrFilter, type Target } from './support'

/** One delivery the fake recorded: to whom, what, and on which channels (the notification's via()). */
export interface SentNotification {
  notifiable: Notifiable
  notification: Notification
  channels: string[]
}

type Filter<N extends Notification> = (notification: N, channels: string[], notifiable: Notifiable) => boolean

/** Notification.route('mail', 'a@b.c'): an on-demand notifiable (Laravel's AnonymousNotifiable). */
export class AnonymousNotifiable implements Notifiable {
  readonly routes = new Map<string, unknown>()

  constructor(private readonly dispatcher: NotificationDispatcher) {}

  route(channel: string, route: unknown): this {
    this.routes.set(channel, route)
    return this
  }

  routeNotificationFor(channel: string): unknown {
    return this.routes.get(channel)
  }

  notify(notification: Notification): Promise<void> {
    return this.dispatcher.send(this, notification)
  }
}

/**
 * 07's toNotifiableList() (Testing can't import Notifications): an array as is; one notifiable when it has
 * routeNotificationFor() (an iterable model is still one notifiable); else any iterable (a Collection, a Set).
 */
function toNotifiableList(notifiables: Notifiable | Iterable<Notifiable>): Notifiable[] {
  if (Array.isArray(notifiables)) return notifiables as Notifiable[]
  if (typeof (notifiables as Partial<Notifiable>).routeNotificationFor === 'function') return [notifiables as Notifiable]
  if (typeof notifiables === 'object' && notifiables !== null && Symbol.iterator in notifiables) {
    return [...(notifiables as Iterable<Notifiable>)]
  }
  return [notifiables as Notifiable]
}

/** Models are the same notifiable when class and key match (Laravel keys its record by class and getKey()). */
function sameNotifiable(a: Notifiable, b: Notifiable): boolean {
  if (a === b) return true
  const keyOf = (n: Notifiable) => {
    const model = n as Notifiable & { getKey?: () => unknown }
    return typeof model.getKey === 'function' ? model.getKey() : undefined
  }
  const key = keyOf(a)
  return key !== undefined && a.constructor === b.constructor && key === keyOf(b)
}

/**
 * Laravel's Notification::fake(): records notifications (send, sendNow, on-demand routes) instead of
 * delivering or queueing them. The Notifiable mixin's notify() resolves the dispatcher per call, so it lands here.
 */
export class NotificationFake implements NotificationDispatcher {
  readonly notifications: SentNotification[] = []

  constructor(readonly dispatcher: NotificationDispatcher | undefined = undefined) {}

  static fake(): NotificationFake {
    const current = bound(NotificationDispatcher)
    return install(NotificationDispatcher, new NotificationFake(current instanceof NotificationFake ? current.dispatcher : current))
  }

  // NotificationDispatcher -------------------------------------------------------------------------------------

  async send(notifiables: Notifiable | Iterable<Notifiable>, notification: Notification): Promise<void> {
    this.record(notifiables, notification)
  }

  async sendNow(notifiables: Notifiable | Iterable<Notifiable>, notification: Notification, channels?: string[]): Promise<void> {
    this.record(notifiables, notification, channels)
  }

  route(channel: string, route: unknown): AnonymousNotifiable {
    return new AnonymousNotifiable(this).route(channel, route)
  }

  /** The Notifications provider calls this in boot(); a fake has no channels to register. */
  extend(_channel: string, _factory: () => NotificationChannel): void {}

  // Assertions ---------------------------------------------------------------------------------------------

  /** Sent to the notifiable(s); a number asserts the count; a filter gets (notification, channels, notifiable). */
  assertSentTo<N extends Notification>(notifiable: Notifiable | Iterable<Notifiable>, notification: Target<N>, callback?: CountOrFilter<[N, string[], Notifiable]>): void {
    for (const one of toNotifiableList(notifiable)) {
      if (typeof callback === 'number') {
        this.assertSentToTimes(one, notification, callback)
        continue
      }
      assert(this.sent(one, notification, callback).length > 0, `The expected [${nameOf(notification)}] notification was not sent.`)
    }
  }

  assertSentToTimes<N extends Notification>(notifiable: Notifiable, notification: Target<N>, times = 1): void {
    const count = this.sent(notifiable, notification).length
    assert(count === times, `Expected [${nameOf(notification)}] to be sent ${times} times, but was sent ${count} times.`, { actual: count, expected: times })
  }

  assertNotSentTo<N extends Notification>(notifiable: Notifiable | Iterable<Notifiable>, notification: Target<N>, callback?: Filter<N>): void {
    for (const one of toNotifiableList(notifiable)) {
      assert(this.sent(one, notification, callback).length === 0, `The unexpected [${nameOf(notification)}] notification was sent.`)
    }
  }

  /** Sent through Notification.route(...) (an anonymous notifiable). */
  assertSentOnDemand<N extends Notification>(notification: Target<N>, callback?: CountOrFilter<[N, string[], AnonymousNotifiable]>): void {
    const matching = this.notifications.filter(
      (record) =>
        record.notifiable instanceof AnonymousNotifiable &&
        matchesAny(record.notification, [notification]) &&
        (typeof callback !== 'function' || callback(record.notification as N, record.channels, record.notifiable)),
    )
    if (typeof callback === 'number') {
      assert(matching.length === callback, `Expected [${nameOf(notification)}] to be sent on demand ${callback} times, but was sent ${matching.length} times.`)
      return
    }
    assert(matching.length > 0, `The expected [${nameOf(notification)}] notification was not sent on demand.`)
  }

  assertNothingSent(): void {
    const names = this.notifications.map((record) => nameOf(record.notification))
    assert(names.length === 0, `Notifications were sent unexpectedly:\n\n- ${names.join('\n- ')}`)
  }

  assertNothingSentTo(notifiable: Notifiable): void {
    const count = this.notifications.filter((record) => sameNotifiable(record.notifiable, notifiable)).length
    assert(count === 0, 'Notifications were sent unexpectedly.')
  }

  /** Sent this many times in total, to anyone. */
  assertSentTimes(notification: Target<Notification>, times: number): void {
    const count = this.notifications.filter((record) => matchesAny(record.notification, [notification])).length
    assert(count === times, `Expected [${nameOf(notification)}] to be sent ${times} times, but was sent ${count} times.`, { actual: count, expected: times })
  }

  assertCount(expected: number): void {
    const actual = this.notifications.length
    assert(actual === expected, `Expected ${expected} notifications to be sent, but ${actual} were sent.`, { actual, expected })
  }

  sent<N extends Notification>(notifiable: Notifiable, notification: Target<N> | Class<N>, callback?: Filter<N>): N[] {
    return this.notifications
      .filter(
        (record) =>
          sameNotifiable(record.notifiable, notifiable) &&
          matchesAny(record.notification, [notification as Target]) &&
          (callback === undefined || callback(record.notification as N, record.channels, record.notifiable)),
      )
      .map((record) => record.notification as N)
  }

  hasSent(notifiable: Notifiable, notification: Target<Notification>): boolean {
    return this.sent(notifiable, notification).length > 0
  }

  private record(notifiables: Notifiable | Iterable<Notifiable>, notification: Notification, channels?: string[]): void {
    notification.id ??= randomUUID()
    for (const notifiable of toNotifiableList(notifiables)) {
      this.notifications.push({ notifiable, notification, channels: channels ?? notification.via(notifiable) })
    }
  }
}
