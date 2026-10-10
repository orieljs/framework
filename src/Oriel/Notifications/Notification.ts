import {
  NotificationDispatcher as NotificationDispatcherToken,
  type Notifiable,
  type Notification as NotificationContract,
  type NotificationChannel,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { facade } from '@orieljs/support'
import { toNotifiableList } from './Dispatcher'
import { resolveDispatcher } from './RoutesNotifications'

/**
 * Mirrors Laravel's Illuminate\Notifications\Notification: override via(), and whichever toXxx() the channels
 * need.
 *
 * The statics are the `Notification` facade, so one export serves both `class InvoicePaid extends Notification`
 * and `Notification.send(users, new InvoicePaid())`.
 */
export abstract class Notification implements NotificationContract {
  id?: string
  abstract via(notifiable: Notifiable): string[]

  /** Queues it when the notification is queueable, otherwise sends now. Accepts one notifiable, an array or any iterable. */
  static send(notifiables: Notifiable | Iterable<Notifiable>, notification: NotificationContract): Promise<void> {
    return resolveDispatcher().send(toNotifiableList(notifiables), notification)
  }

  static sendNow(
    notifiables: Notifiable | Iterable<Notifiable>,
    notification: NotificationContract,
    channels?: string[],
  ): Promise<void> {
    return resolveDispatcher().sendNow(toNotifiableList(notifiables), notification, channels)
  }

  /** On-demand: `Notification.route('mail', 'a@b.c').notify(new InvoicePaid())`. */
  static route(channel: string, route: unknown): Notifiable & { notify(notification: NotificationContract): Promise<void> } {
    return resolveDispatcher().route(channel, route)
  }

  static extend(channel: string, factory: () => NotificationChannel): void {
    resolveDispatcher().extend(channel, factory)
  }

  /** Replace the dispatcher in the current container (what a NotificationFake uses). */
  static swap(fake: NotificationDispatcher): void {
    facade<NotificationDispatcher>(NotificationDispatcherToken).swap(fake)
  }
}
