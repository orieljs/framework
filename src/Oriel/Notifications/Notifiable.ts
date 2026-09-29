import {
  NotificationDispatcher as NotificationDispatcherToken,
  type ModelInstance,
  type Notifiable as NotifiableContract,
  type Notification,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { fetchNotifications, type DatabaseNotificationRecord } from './channels/DatabaseNotificationChannel'
import { NotDatabaseNotifiableError, NotificationDispatcherUnavailableError } from './errors'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NotifiableConstructor = new (...args: any[]) => object

/** The bound NotificationDispatcher, or a clear error when the Notifications component isn't registered. */
export function resolveDispatcher(): NotificationDispatcher {
  const container = currentContainer()
  if (!container?.bound(NotificationDispatcherToken)) throw new NotificationDispatcherUnavailableError()
  return container.make(NotificationDispatcherToken)
}

function requireKey(instance: object): unknown {
  const model = instance as Partial<ModelInstance>
  if (typeof model.getKey !== 'function') throw new NotDatabaseNotifiableError(instance.constructor.name)
  return model.getKey()
}

/**
 * Mirrors Laravel's Illuminate\Notifications\Notifiable trait: `class User extends Notifiable(Model) {}`. Custom
 * routing per channel follows Laravel's own resolution order: a `routeNotificationFor<Channel>()` method (Studly
 * name) wins if present, else 'mail' reads `email`/`getAttribute('email')`, 'database' returns the instance itself
 * (the database channel derives the table row from it directly), and anything else is unrouted (`undefined`).
 */
export function Notifiable<TBase extends NotifiableConstructor>(Base: TBase) {
  return class NotifiableMixin extends Base implements NotifiableContract {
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

    notifications(): Promise<DatabaseNotificationRecord[]> {
      return fetchNotifications(this.constructor.name, requireKey(this))
    }

    unreadNotifications(): Promise<DatabaseNotificationRecord[]> {
      return fetchNotifications(this.constructor.name, requireKey(this), 'unread')
    }

    readNotifications(): Promise<DatabaseNotificationRecord[]> {
      return fetchNotifications(this.constructor.name, requireKey(this), 'read')
    }
  }
}
