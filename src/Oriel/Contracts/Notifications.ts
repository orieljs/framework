import { token } from './Container'
import type { ModelInstance } from './Database'

export interface Notifiable {
  /** e.g. 'mail' → email address, 'database' → the model itself. */
  routeNotificationFor(channel: string, notification: Notification): unknown
}

export interface Notification {
  /** Optional id; set by the dispatcher when missing. */
  id?: string
  via(notifiable: Notifiable): string[]
  /** Returns a Mailable (Contracts/Mail) or the Notifications MailMessage builder. */
  toMail?(notifiable: Notifiable): unknown
  toDatabase?(notifiable: Notifiable): Record<string, unknown>
  toArray?(notifiable: Notifiable): Record<string, unknown>
}

export interface NotificationChannel {
  send(notifiable: Notifiable, notification: Notification): Promise<void>
}

export interface NotificationDispatcher {
  /** Queues it when the notification is queueable, otherwise sends immediately. */
  send(notifiables: Notifiable | Notifiable[], notification: Notification): Promise<void>
  sendNow(notifiables: Notifiable | Notifiable[], notification: Notification, channels?: string[]): Promise<void>
  /** On-demand: Notification.route('mail', 'a@b.c').notify(n). */
  route(channel: string, route: unknown): Notifiable & { notify(notification: Notification): Promise<void> }
  extend(channel: string, factory: () => NotificationChannel): void
}
export const NotificationDispatcher = token<NotificationDispatcher>('Notifications.Dispatcher')

/**
 * A stored database notification (Laravel's DatabaseNotification model): one row of the `notifications` table, with
 * its snake_case columns. `user.notifications()`, `unreadNotifications()` and `readNotifications()` query these,
 * newest first.
 */
export interface DatabaseNotification extends ModelInstance {
  /** A UUID. */
  readonly id: string
  /** The notification's class name. */
  readonly type: string
  /** What the notification's toDatabase() (or toArray()) returned. */
  readonly data: Record<string, unknown>
  read_at: Date | null
  readonly created_at: Date | null
  readonly updated_at: Date | null
  /** Sets read_at to now and saves, unless it is already read. */
  markAsRead(): Promise<void>
  /** Clears read_at and saves, unless it is already unread. */
  markAsUnread(): Promise<void>
  read(): boolean
  unread(): boolean
}
