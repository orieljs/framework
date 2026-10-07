import { ConfigRepository, type MailRecipient } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

export interface MailMessageAction {
  text: string
  url: string
}

/**
 * Laravel's Illuminate\Notifications\Messages\MailMessage: greeting/line/action/salutation, rendered to a default
 * HTML+text template with no View involved. line() appends to the intro before action() is called, and to the
 * outro afterwards — exactly like Laravel's SimpleMessage.
 */
export class MailMessage {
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
  fromAddress?: MailRecipient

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

  /** Renders the default notification mail template. No ViewFactory involved. */
  render(): { html: string; text: string } {
    const greeting = this.greetingLine ?? 'Hello!'
    const html: string[] = [`<p>${escapeHtml(greeting)}</p>`]
    const text: string[] = [greeting]

    for (const line of this.introLines) {
      html.push(`<p>${escapeHtml(line)}</p>`)
      text.push(line)
    }
    if (this.actionData) {
      const { text: actionText, url } = this.actionData
      html.push(`<p><a href="${escapeHtml(url)}" class="button" target="_blank">${escapeHtml(actionText)}</a></p>`)
      text.push(`${actionText}: ${url}`)
    }
    for (const line of this.outroLines) {
      html.push(`<p>${escapeHtml(line)}</p>`)
      text.push(line)
    }
    const salutation = this.salutationLine ?? `Regards,\n${appName()}`
    html.push(`<p>${escapeHtml(salutation).replace(/\n/g, '<br>')}</p>`)
    text.push(salutation)

    return { html: `<!doctype html><html><body>${html.join('\n')}</body></html>`, text: text.join('\n\n') }
  }
}

/** config('app.name') when there is a container with config, else 'Oriel'. */
function appName(): string {
  const container = currentContainer()
  const name = container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<unknown>('app.name') : undefined
  return typeof name === 'string' && name !== '' ? name : 'Oriel'
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
