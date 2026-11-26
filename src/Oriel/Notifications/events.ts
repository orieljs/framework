import type { Notifiable, Notification } from '@orieljs/contracts'

/** Laravel's NotificationSending: a channel is about to send; a listener that returns false skips that channel. */
export class NotificationSending {
  constructor(
    readonly notifiable: Notifiable,
    readonly notification: Notification,
    readonly channel: string,
  ) {}
}

/** Laravel's NotificationSent: a channel sent it, with what the channel returned. */
export class NotificationSent {
  constructor(
    readonly notifiable: Notifiable,
    readonly notification: Notification,
    readonly channel: string,
    readonly response: unknown,
  ) {}
}

/** Laravel's NotificationFailed: a channel threw; the error then propagates. */
export class NotificationFailed {
  constructor(
    readonly notifiable: Notifiable,
    readonly notification: Notification,
    readonly channel: string,
    readonly data: { exception: unknown },
  ) {}
}
