import { randomUUID } from 'node:crypto'
import {
  BusDispatcher as BusDispatcherToken,
  EventDispatcher,
  type Container,
  type Notifiable,
  type Notification,
  type NotificationChannel,
  type NotificationDispatcher as NotificationDispatcherContract,
} from '@orieljs/contracts'
import { AnonymousNotifiable } from './AnonymousNotifiable'
import { NotificationQueueUnavailableError, UnknownNotificationChannelError } from './errors'
import { NotificationFailed, NotificationSending, NotificationSent } from './events'
import { SendQueuedNotifications } from './Jobs/SendQueuedNotifications'
import { SHOULD_QUEUE } from './symbols'

/**
 * Matches the Queue/Bus protocol's `isQueueable()` exactly: true when the notification carries ShouldQueue's
 * `shouldQueue: true` or `SHOULD_QUEUE === true`, or has a defined value for any of ShouldQueue's fields, or
 * declares a `uniqueId()`/`retryUntil()` method (same rule as Mail's `isQueueableMailable`). Call sendNow() to send
 * a queueable notification right away.
 */
function isQueueableNotification(notification: Notification): boolean {
  const record = notification as unknown as Record<PropertyKey, unknown>
  if (record.shouldQueue === true || record[SHOULD_QUEUE] === true) return true
  return (
    record.connection !== undefined ||
    record.queue !== undefined ||
    record.delay !== undefined ||
    record.tries !== undefined ||
    record.backoff !== undefined ||
    record.timeout !== undefined ||
    typeof record.uniqueId === 'function' ||
    typeof record.retryUntil === 'function'
  )
}

/**
 * The notification one notifiable receives. With no id set, a shallow copy (same prototype, own fields copied)
 * carrying a fresh id, so every notifiable gets its own id (the database channel's primary key) and the caller's
 * instance is left untouched; a caller-preset id is kept as is. The copy keeps its class, so Queue's serializer
 * restores it as that class on the worker.
 */
function forNotifiable(notification: Notification): Notification {
  if (notification.id) return notification
  const copy = Object.assign(Object.create(Object.getPrototypeOf(notification) as object) as Notification, notification)
  copy.id = randomUUID()
  return copy
}

/**
 * One notifiable, an array, or any other iterable of them (a Database `Collection` from `await User.where(...).get()`,
 * a Set, ...), as Laravel's `Notification::send($users, ...)` accepts. A notifiable is recognised by its
 * routeNotificationFor() method first, so an iterable model is still treated as one notifiable.
 */
export function toNotifiableList(notifiables: Notifiable | Iterable<Notifiable>): Notifiable[] {
  if (Array.isArray(notifiables)) return notifiables as Notifiable[]
  if (typeof (notifiables as Partial<Notifiable>).routeNotificationFor === 'function') return [notifiables as Notifiable]
  if (typeof notifiables === 'object' && notifiables !== null && Symbol.iterator in notifiables) {
    return [...(notifiables as Iterable<Notifiable>)]
  }
  return [notifiables as Notifiable]
}

/** Resolves channels by name from a factory map — mirrors MailManager's driver resolution. */
export class Dispatcher implements NotificationDispatcherContract {
  private readonly factories = new Map<string, () => NotificationChannel>()
  private readonly channels = new Map<string, NotificationChannel>()

  constructor(private readonly container: Container) {}

  extend(channel: string, factory: () => NotificationChannel): void {
    this.factories.set(channel, factory)
    this.channels.delete(channel)
  }

  private resolve(name: string): NotificationChannel {
    const cached = this.channels.get(name)
    if (cached) return cached
    const factory = this.factories.get(name)
    if (!factory) throw new UnknownNotificationChannelError(name)
    const channel = factory()
    this.channels.set(name, channel)
    return channel
  }

  async send(notifiables: Notifiable | Iterable<Notifiable>, notification: Notification): Promise<void> {
    const list = toNotifiableList(notifiables)
    if (list.length === 0) return
    if (isQueueableNotification(notification)) {
      if (!this.container.bound(BusDispatcherToken)) throw new NotificationQueueUnavailableError()
      const bus = this.container.make(BusDispatcherToken)
      // One job per notifiable per channel, as Laravel does, so a failing channel or recipient retries alone.
      for (const notifiable of list) {
        const own = forNotifiable(notification)
        for (const channel of notification.via(notifiable)) {
          await bus.dispatch(new SendQueuedNotifications([notifiable], own, [channel]))
        }
      }
      return
    }
    await this.sendNow(list, notification)
  }

  async sendNow(notifiables: Notifiable | Iterable<Notifiable>, notification: Notification, channels?: string[]): Promise<void> {
    const list = toNotifiableList(notifiables)
    for (const notifiable of list) {
      const own = forNotifiable(notification)
      const names = channels ?? notification.via(notifiable)
      for (const name of names) {
        // An on-demand notifiable has no model to store a row against, so it skips 'database' as in Laravel.
        if (name === 'database' && notifiable instanceof AnonymousNotifiable) continue
        await this.sendToNotifiable(notifiable, own, name)
      }
    }
  }

  /**
   * Laravel's sendToNotifiable(): NotificationSending first (a listener's false skips this channel), then the channel,
   * then NotificationSent with what it returned; NotificationFailed if it throws, and the error goes on.
   */
  private async sendToNotifiable(notifiable: Notifiable, notification: Notification, channel: string): Promise<void> {
    const events = this.container.bound(EventDispatcher) ? this.container.make(EventDispatcher) : undefined
    if (events !== undefined && (await events.until(new NotificationSending(notifiable, notification, channel))) === false) return
    let response: unknown
    try {
      response = await this.resolve(channel).send(notifiable, notification)
    } catch (exception) {
      await events?.dispatch(new NotificationFailed(notifiable, notification, channel, { exception }))
      throw exception
    }
    await events?.dispatch(new NotificationSent(notifiable, notification, channel, response))
  }

  /** On-demand: an AnonymousNotifiable, whose notify() goes through the bound NotificationDispatcher. */
  route(channel: string, route: unknown): AnonymousNotifiable {
    return new AnonymousNotifiable().route(channel, route)
  }
}
