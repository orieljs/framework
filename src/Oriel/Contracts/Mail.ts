import { token } from './Container'

export interface Address {
  address: string
  name?: string
}
/** A plain email string, an Address, or anything with email (+ optional name), such as a User model. */
export type MailRecipient = string | Address | { email: string; name?: string }

export interface Envelope {
  from?: MailRecipient
  to?: MailRecipient[]
  cc?: MailRecipient[]
  bcc?: MailRecipient[]
  replyTo?: MailRecipient[]
  subject?: string
  tags?: string[]
  metadata?: Record<string, string>
}

export interface Content {
  /** A View name, rendered by ViewFactory (TSX). */
  view?: string
  /** A plain-text view name. */
  text?: string
  /** Raw HTML (used when no view is given). */
  htmlString?: string
  /** Raw plain-text body (used when no text view is given). */
  textString?: string
  with?: Record<string, unknown>
}

export interface Attachment {
  name: string
  path?: string
  data?: Uint8Array | string
  mime?: string
}

/** Laravel 10+ style mailable: envelope() + content() + attachments(). */
export interface Mailable {
  envelope(): Envelope | Promise<Envelope>
  content(): Content | Promise<Content>
  attachments?(): Attachment[] | Promise<Attachment[]>
}

/** Fully rendered message handed to a transport. */
export interface OutgoingMessage {
  from: Address
  to: Address[]
  cc: Address[]
  bcc: Address[]
  replyTo: Address[]
  subject: string
  html?: string
  text?: string
  attachments: Attachment[]
  headers: Record<string, string>
}

export interface SentMessage {
  messageId: string
  message: OutgoingMessage
}

export interface MailTransport {
  send(message: OutgoingMessage): Promise<SentMessage>
}

export interface PendingMail {
  cc(recipients: MailRecipient | MailRecipient[]): this
  bcc(recipients: MailRecipient | MailRecipient[]): this
  send(mailable: Mailable): Promise<SentMessage | undefined>
  /** Sends at once, even when the mailable is queueable (Laravel's sendNow()). A fake resolves undefined. */
  sendNow(mailable: Mailable): Promise<SentMessage | undefined>
  queue(mailable: Mailable): Promise<void>
  later(delaySeconds: number, mailable: Mailable): Promise<void>
}

export interface Mailer {
  to(recipients: MailRecipient | MailRecipient[]): PendingMail
  /** Sends to the recipients given in the mailable's envelope. Queues it if the mailable is queueable. */
  send(mailable: Mailable): Promise<SentMessage | undefined>
  /** Sends to the envelope's recipients at once, even when the mailable is queueable (Laravel's sendNow()). */
  sendNow(mailable: Mailable): Promise<SentMessage | undefined>
  queue(mailable: Mailable): Promise<void>
}

export interface MailManager extends Mailer {
  mailer(name?: string): Mailer
  extend(transport: string, factory: (config: Record<string, unknown>) => MailTransport): void
}
export const MailManager = token<MailManager>('Mail.Manager')
