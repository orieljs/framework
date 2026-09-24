import { token } from './Container'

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
