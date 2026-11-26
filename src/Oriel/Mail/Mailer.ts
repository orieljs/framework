import {
  BusDispatcher as BusDispatcherToken,
  EventDispatcher,
  type Address,
  type Job,
  type Mailable,
  type MailRecipient,
  type Mailer as MailerContract,
  type MailTransport,
  type OutgoingMessage,
  type PendingMail as PendingMailContract,
  type SentMessage,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { normalizeAddress, normalizeAddresses } from './address'
import { MailQueueUnavailableError, MissingRecipientError } from './errors'
import { MessageSending, MessageSent } from './events'
import { renderContent } from './render'
import { SHOULD_QUEUE } from './symbols'

export interface RecipientOverrides {
  to?: Address[]
  cc?: Address[]
  bcc?: Address[]
}

/** Builds the queue job for a mailable. Decoupled from the concrete SendQueuedMailable class so this
 * file has no forward reference to it, and so tests can inject a fake job. */
export type QueuedMailableFactory = (
  mailerName: string | undefined,
  mailable: Mailable,
  overrides?: RecipientOverrides,
) => Job

/**
 * Matches the Queue/Bus protocol's `isQueueable()` exactly: true when the mailable carries ShouldQueue's
 * `shouldQueue: true` or `SHOULD_QUEUE === true`, or has a defined value for any of ShouldQueue's fields, or
 * declares a `uniqueId()`/`retryUntil()` method. Call queue()/later() explicitly to queue a mailable that declares
 * none of these.
 */
function isQueueableMailable(mailable: Mailable): boolean {
  const record = mailable as unknown as Record<PropertyKey, unknown>
  if (record.shouldQueue === true || record[SHOULD_QUEUE] === true) return true
  return (
    record.connection !== undefined ||
    record.queue !== undefined ||
    record.delay !== undefined ||
    record.tries !== undefined ||
    record.backoff !== undefined ||
    record.timeout !== undefined ||
    typeof record.uniqueId === 'function' ||
    typeof record.retryUntil === 'function'
  )
}

export class MailerImpl implements MailerContract {
  constructor(
    private readonly name: string,
    private readonly transport: MailTransport,
    private readonly defaultFrom: Address | undefined,
    private readonly makeQueuedJob: QueuedMailableFactory,
  ) {}

  to(recipients: MailRecipient | MailRecipient[]): PendingMailContract {
    return new PendingMail(this, normalizeAddresses(recipients))
  }

  async send(mailable: Mailable, overrides?: RecipientOverrides): Promise<SentMessage | undefined> {
    if (isQueueableMailable(mailable)) {
      await this.queue(mailable, overrides)
      return undefined
    }
    return this.sendNow(mailable, overrides)
  }

  async queue(mailable: Mailable, overrides?: RecipientOverrides): Promise<void> {
    await this.dispatch(this.makeQueuedJob(this.name, mailable, overrides))
  }

  async later(delaySeconds: number, mailable: Mailable, overrides?: RecipientOverrides): Promise<void> {
    const job = this.makeQueuedJob(this.name, mailable, overrides)
    job.delay = delaySeconds
    await this.dispatch(job)
  }

  private async dispatch(job: Job): Promise<void> {
    const container = currentContainer()
    if (!container?.bound(BusDispatcherToken)) throw new MailQueueUnavailableError()
    await container.make(BusDispatcherToken).dispatch(job)
  }

  /** Renders and delivers immediately, bypassing the queueable check. Used by send() and by the queued job's
   * handle(), once it's already running on the worker. Dispatches MessageSending, whose listener may stop the message
   * by returning false (then this resolves undefined), and MessageSent. */
  async sendNow(mailable: Mailable, overrides?: RecipientOverrides): Promise<SentMessage | undefined> {
    const envelope = await mailable.envelope()
    const to = overrides?.to && overrides.to.length > 0 ? overrides.to : normalizeAddresses(envelope.to)
    if (to.length === 0) throw new MissingRecipientError()
    const cc = [...normalizeAddresses(envelope.cc), ...(overrides?.cc ?? [])]
    const bcc = [...normalizeAddresses(envelope.bcc), ...(overrides?.bcc ?? [])]
    const replyTo = normalizeAddresses(envelope.replyTo)
    const from = envelope.from ? normalizeAddress(envelope.from) : this.defaultFrom
    if (!from) throw new MissingRecipientError()
    const content = await mailable.content()
    const rendered = await renderContent(content)
    const attachments = (await mailable.attachments?.()) ?? []
    const message: OutgoingMessage = {
      from,
      to,
      cc,
      bcc,
      replyTo,
      subject: envelope.subject ?? '',
      html: rendered.html,
      text: rendered.text,
      attachments,
      headers: {},
    }
    const container = currentContainer()
    const events = container?.bound(EventDispatcher) ? container.make(EventDispatcher) : undefined
    const data = { mailable }
    // Laravel's shouldSendMessage(): only a listener's false stops it.
    if (events !== undefined && (await events.until(new MessageSending(message, data))) === false) return undefined
    const sent = await this.transport.send(message)
    await events?.dispatch(new MessageSent(message, sent, data))
    return sent
  }
}

class PendingMail implements PendingMailContract {
  private readonly ccList: Address[] = []
  private readonly bccList: Address[] = []

  constructor(
    private readonly mailer: MailerImpl,
    private readonly toList: Address[],
  ) {}

  cc(recipients: MailRecipient | MailRecipient[]): this {
    this.ccList.push(...normalizeAddresses(recipients))
    return this
  }

  bcc(recipients: MailRecipient | MailRecipient[]): this {
    this.bccList.push(...normalizeAddresses(recipients))
    return this
  }

  private overrides(): RecipientOverrides {
    return { to: this.toList, cc: this.ccList, bcc: this.bccList }
  }

  async send(mailable: Mailable): Promise<SentMessage | undefined> {
    return this.mailer.send(mailable, this.overrides())
  }

  async sendNow(mailable: Mailable): Promise<SentMessage | undefined> {
    return this.mailer.sendNow(mailable, this.overrides())
  }

  async queue(mailable: Mailable): Promise<void> {
    await this.mailer.queue(mailable, this.overrides())
  }

  async later(delaySeconds: number, mailable: Mailable): Promise<void> {
    await this.mailer.later(delaySeconds, mailable, this.overrides())
  }
}
