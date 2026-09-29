import type { Attachment, Content, Envelope, MailRecipient, Mailable as MailableContract } from '@orieljs/contracts'

/**
 * Laravel-style Mailable. New code overrides envelope()/content()/attachments() directly. Legacy (pre-Laravel-9)
 * code overrides build() instead, and calls the fluent subject()/view()/text()/html()/from()/with()/attach()
 * methods, which feed the default envelope()/content()/attachments() below. build() runs at most once.
 */
export abstract class Mailable implements MailableContract {
  protected mailSubject?: string
  protected mailView?: string
  protected mailTextView?: string
  protected mailHtml?: string
  protected mailFrom?: MailRecipient
  protected mailData: Record<string, unknown> = {}
  protected mailAttachments: Attachment[] = []
  private built = false

  /** Legacy hook: override this and call the fluent methods below instead of envelope()/content()/attachments(). */
  build?(): void | Promise<void>

  subject(subject: string): this {
    this.mailSubject = subject
    return this
  }

  view(view: string): this {
    this.mailView = view
    return this
  }

  text(view: string): this {
    this.mailTextView = view
    return this
  }

  html(html: string): this {
    this.mailHtml = html
    return this
  }

  from(address: MailRecipient): this {
    this.mailFrom = address
    return this
  }

  with(key: string | Record<string, unknown>, value?: unknown): this {
    if (typeof key === 'string') this.mailData[key] = value
    else Object.assign(this.mailData, key)
    return this
  }

  attach(attachment: Attachment): this {
    this.mailAttachments.push(attachment)
    return this
  }

  private async ensureBuilt(): Promise<void> {
    if (this.built) return
    this.built = true
    await this.build?.()
  }

  async envelope(): Promise<Envelope> {
    await this.ensureBuilt()
    return { subject: this.mailSubject, from: this.mailFrom }
  }

  async content(): Promise<Content> {
    await this.ensureBuilt()
    return { view: this.mailView, text: this.mailTextView, htmlString: this.mailHtml, with: this.mailData }
  }

  async attachments(): Promise<Attachment[]> {
    await this.ensureBuilt()
    return this.mailAttachments
  }
}
