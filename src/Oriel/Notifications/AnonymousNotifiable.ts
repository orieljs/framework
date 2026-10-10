import type { Notifiable, Notification } from '@orieljs/contracts'
import { resolveDispatcher } from './RoutesNotifications'

/**
 * Returned by `Notification.route(channel, address)` for sending to an address with no model behind it. The
 * routes are an own plain record and every method sits on the prototype, so a queued on-demand notification
 * survives Queue's serializer (which rejects functions in own fields) and is restored on the worker as this class
 * (registered as `'Notifications.AnonymousNotifiable'` in ClassRegistry).
 */
export class AnonymousNotifiable implements Notifiable {
  routes: Record<string, unknown> = {}

  /** Adds a route; chains, so one on-demand notifiable can go to several channels. */
  route(channel: string, route: unknown): this {
    this.routes[channel] = route
    return this
  }

  routeNotificationFor(channel: string): unknown {
    return this.routes[channel]
  }

  async notify(notification: Notification): Promise<void> {
    await resolveDispatcher().send(this, notification)
  }

  async notifyNow(notification: Notification, channels?: string[]): Promise<void> {
    await resolveDispatcher().sendNow(this, notification, channels)
  }
}
