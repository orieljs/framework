import { type Attachment, ConfigRepository, type MailRecipient } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { type MailLevel, renderNotificationMail } from './mail/template'

export interface MailMessageAction {
  text: string
  url: string
}

/**
 * Laravel's Illuminate\Notifications\Messages\MailMessage: greeting/line/action/salutation, rendered to Laravel's
 * default notification mail (HTML and text) with no View involved. line() appends to the intro before action() is
 * called, and to the outro afterwards — exactly like Laravel's SimpleMessage.
 */
export class MailMessage {
  /** info, success or error: the colour of the button, and error() greets with "Whoops!". Laravel's `$level`. */
  levelName: MailLevel = 'info'
  subjectLine?: string
  greetingLine?: string
  introLines: string[] = []
  actionData?: MailMessageAction
  outroLines: string[] = []
  /** Unset: "Regards," and config('app.name'), as Laravel's template. */
  salutationLine?: string
  toAddresses: MailRecipient[] = []
  ccAddresses: MailRecipient[] = []
  bccAddresses: MailRecipient[] = []
  replyToAddresses: MailRecipient[] = []
  fromAddress?: MailRecipient
  attachments: Attachment[] = []

  /** A green button: something went well. */
  success(): this {
    return this.level('success')
  }

  /** A red button, and "Whoops!" when there is no greeting: something went wrong. */
  error(): this {
    return this.level('error')
  }

  level(level: MailLevel): this {
    this.levelName = level
    return this
  }

  subject(subject: string): this {
    this.subjectLine = subject
    return this
  }

  greeting(greeting: string): this {
    this.greetingLine = greeting
    return this
  }

  /** Before action(), appends to the intro; after action(), to the outro. */
  line(text: string): this {
    ;(this.actionData ? this.outroLines : this.introLines).push(text)
    return this
  }

  lines(lines: string[]): this {
    for (const line of lines) this.line(line)
    return this
  }

  /** line(), when the condition holds. */
  lineIf(condition: boolean, text: string): this {
    return condition ? this.line(text) : this
  }

  /** lines(), when the condition holds. */
  linesIf(condition: boolean, lines: string[]): this {
    return condition ? this.lines(lines) : this
  }

  action(text: string, url: string): this {
    this.actionData = { text, url }
    return this
  }

  salutation(salutation: string): this {
    this.salutationLine = salutation
    return this
  }

  from(address: MailRecipient): this {
    this.fromAddress = address
    return this
  }

  to(recipients: MailRecipient | MailRecipient[]): this {
    this.toAddresses.push(...(Array.isArray(recipients) ? recipients : [recipients]))
    return this
  }

  cc(recipients: MailRecipient | MailRecipient[]): this {
    this.ccAddresses.push(...(Array.isArray(recipients) ? recipients : [recipients]))
    return this
  }

  bcc(recipients: MailRecipient | MailRecipient[]): this {
    this.bccAddresses.push(...(Array.isArray(recipients) ? recipients : [recipients]))
    return this
  }

  replyTo(recipients: MailRecipient | MailRecipient[]): this {
    this.replyToAddresses.push(...(Array.isArray(recipients) ? recipients : [recipients]))
    return this
  }

  /** Attaches a file by its path: `as` names it in the mail (its file name by default), `mime` gives its type. */
  attach(path: string, options: { as?: string; mime?: string } = {}): this {
    this.attachments.push({ name: options.as ?? path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1), path, ...(options.mime === undefined ? {} : { mime: options.mime }) })
    return this
  }

  /** Attaches bytes or text under a file name. */
  attachData(data: Uint8Array | string, name: string, options: { mime?: string } = {}): this {
    this.attachments.push({ name, data, ...(options.mime === undefined ? {} : { mime: options.mime }) })
    return this
  }

  /** Renders Laravel's default notification mail, HTML and text. No ViewFactory involved. */
  render(): { html: string; text: string } {
    return renderNotificationMail({
      level: this.levelName,
      greeting: this.greetingLine,
      introLines: this.introLines,
      actionText: this.actionData?.text,
      actionUrl: this.actionData?.url,
      outroLines: this.outroLines,
      salutation: this.salutationLine,
      appName: appConfig('app.name', 'Oriel'),
      appUrl: appConfig('app.url', 'http://localhost'),
      year: new Date().getFullYear(),
    })
  }
}

/** A config value (`app.name`, `app.url`) when there is a container with config and the value is set, else `fallback`. */
function appConfig(key: string, fallback: string): string {
  const container = currentContainer()
  const value = container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<unknown>(key) : undefined
  return typeof value === 'string' && value !== '' ? value : fallback
}
