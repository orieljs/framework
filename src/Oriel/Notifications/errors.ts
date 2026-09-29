import type { OrielError } from '@orieljs/contracts'

export class UnrenderableNotificationMailError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnrenderableNotificationMailError'
  constructor(notification: string) {
    super(
      `[${notification}].toMail() must return a Mailable, a MailMessage, or ` +
        '{ subject?, greeting?, lines, actionText?, actionUrl?, outroLines?, salutation? }.',
    )
  }
}

export class MailUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'MailUnavailableError'
  constructor() {
    super("Sending a notification's mail requires the Mail component. Register MailManager first.")
  }
}

export class DatabaseUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'DatabaseUnavailableError'
  constructor() {
    super('The database notification channel requires the Database component. Register DatabaseManager first.')
  }
}

export class NotDatabaseNotifiableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'NotDatabaseNotifiableError'
  constructor(notifiable: string) {
    super(`[${notifiable}] has no getKey() — the database channel and notification-listing methods need a model.`)
  }
}

export class UnrenderableNotificationDataError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnrenderableNotificationDataError'
  constructor(notification: string) {
    super(`[${notification}] needs a toDatabase() or toArray() method to use the database channel.`)
  }
}

export class UnknownNotificationChannelError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownNotificationChannelError'
  constructor(channel: string) {
    super(`Notification channel [${channel}] is not registered. Register it first with NotificationDispatcher.extend().`)
  }
}

export class NotificationQueueUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'NotificationQueueUnavailableError'
  constructor() {
    super('Queueing a notification requires the Bus component. Register BusDispatcher, or call sendNow() instead.')
  }
}

export class NotificationDispatcherUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'NotificationDispatcherUnavailableError'
  constructor() {
    super('notify()/notifyNow() require the Notifications component. Register NotificationDispatcher first.')
  }
}
