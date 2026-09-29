import {
  MailManager as MailManagerToken,
  type Mailable,
  type MailRecipient,
  type Notifiable,
  type Notification,
  type NotificationChannel,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { MailUnavailableError, UnrenderableNotificationMailError } from '../errors'
import { MailMessage } from '../MailMessage'

/**
 * What Auth's default ResetPassword notification's toMail() returns: plain data, since Auth can't import
 * Notifications. `{ subject, lines, actionText, actionUrl, outroLines }` exactly; `greeting`/`salutation` are
 * optional extensions any other notification's plain toMail() may also use.
 */
export interface PlainNotificationMail {
  subject?: string
  greeting?: string
  lines: string[]
  actionText?: string
  actionUrl?: string
  outroLines?: string[]
  salutation?: string
}

function isMailable(value: unknown): value is Mailable {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Mailable).envelope === 'function' &&
    typeof (value as Mailable).content === 'function'
  )
}

function isPlainNotificationMail(value: unknown): value is PlainNotificationMail {
  return typeof value === 'object' && value !== null && Array.isArray((value as PlainNotificationMail).lines)
}

function toMailMessage(result: unknown, notificationName: string): MailMessage {
  if (result instanceof MailMessage) return result
  if (!isPlainNotificationMail(result)) throw new UnrenderableNotificationMailError(notificationName)
  const message = new MailMessage()
  if (result.subject) message.subject(result.subject)
  if (result.greeting) message.greeting(result.greeting)
  message.lines(result.lines)
  if (result.actionText && result.actionUrl) message.action(result.actionText, result.actionUrl)
  for (const line of result.outroLines ?? []) message.line(line)
  if (result.salutation) message.salutation(result.salutation)
  return message
}

/**
 * Wraps a MailMessage as a Mailable, so it can go through MailManager.send() without a View: the default template's
 * HTML goes in `htmlString` and its plain-text twin in `textString`.
 */
function mailableFromMessage(message: MailMessage, fallbackTo: MailRecipient[]): Mailable {
  return {
    envelope: async () => ({
      subject: message.subjectLine ?? '',
      to: message.toAddresses.length > 0 ? message.toAddresses : fallbackTo,
      cc: message.ccAddresses,
      bcc: message.bccAddresses,
      from: message.fromAddress,
    }),
    content: async () => {
      const rendered = message.render()
      return { htmlString: rendered.html, textString: rendered.text }
    },
  }
}

function normalizeRoute(route: unknown): MailRecipient[] {
  if (route === undefined || route === null) return []
  return Array.isArray(route) ? (route as MailRecipient[]) : [route as MailRecipient]
}

export class MailNotificationChannel implements NotificationChannel {
  async send(notifiable: Notifiable, notification: Notification): Promise<void> {
    if (!notification.toMail) throw new UnrenderableNotificationMailError(notification.constructor.name)
    const result = await notification.toMail(notifiable)
    const to = normalizeRoute(notifiable.routeNotificationFor('mail', notification))

    // Matches Laravel's MailChannel: with no route and no Mailable to supply its own recipients, there's nothing to send.
    if (to.length === 0 && !isMailable(result)) return

    const mailable = isMailable(result) ? result : mailableFromMessage(toMailMessage(result, notification.constructor.name), to)
    const container = currentContainer()
    if (!container?.bound(MailManagerToken)) throw new MailUnavailableError()
    // MailManager.send() is the only send path the contract offers, so a queueable Mailable returned from toMail()
    // is queued again from here (even when this notification is itself running on a queue worker).
    await container.make(MailManagerToken).send(mailable)
  }
}
