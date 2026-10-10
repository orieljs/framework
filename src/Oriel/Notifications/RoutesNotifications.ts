import {
  NotificationDispatcher as NotificationDispatcherToken,
  type Notifiable as NotifiableContract,
  type Notification,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { NotificationDispatcherUnavailableError } from './errors'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NotifiableConstructor = new (...args: any[]) => object

/** The bound NotificationDispatcher, or a clear error when the Notifications component isn't registered. */
export function resolveDispatcher(): NotificationDispatcher {
  const container = currentContainer()
  if (!container?.bound(NotificationDispatcherToken)) throw new NotificationDispatcherUnavailableError()
  return container.make(NotificationDispatcherToken)
}

/**
 * Laravel's RoutesNotifications trait: `notify()`, `notifyNow()` and `routeNotificationFor()`. Apps use
 * `Notifiable` from '@orieljs/framework', which adds the database notifications relations. Custom routing per
 * channel follows Laravel's order: a `routeNotificationFor<Channel>()` method (Studly name) wins if present, else
 * 'mail' reads `email`/`getAttribute('email')`, 'database' returns the instance itself (the database channel derives
 * the row from it), and anything else is unrouted (`undefined`).
 */
export function RoutesNotifications<TBase extends NotifiableConstructor>(Base: TBase) {
  return class RoutesNotificationsMixin extends Base implements NotifiableContract {
    routeNotificationFor(channel: string, notification: Notification): unknown {
      const custom = (this as unknown as Record<string, unknown>)[`routeNotificationFor${Str.studly(channel)}`]
      if (typeof custom === 'function') return (custom as (n: Notification) => unknown).call(this, notification)
      if (channel === 'mail') {
        const withAttrs = this as unknown as { email?: string; getAttribute?: (key: string) => unknown }
        return typeof withAttrs.getAttribute === 'function' ? withAttrs.getAttribute('email') : withAttrs.email
      }
      if (channel === 'database') return this
      return undefined
    }

    async notify(notification: Notification): Promise<void> {
      await resolveDispatcher().send(this as unknown as NotifiableContract, notification)
    }

    async notifyNow(notification: Notification, channels?: string[]): Promise<void> {
      await resolveDispatcher().sendNow(this as unknown as NotifiableContract, notification, channels)
    }
  }
}
