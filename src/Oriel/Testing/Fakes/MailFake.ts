import { MailManager, type Address, type Mailable, type Mailer, type MailRecipient, type MailTransport, type PendingMail, type SentMessage } from '@orieljs/contracts'
import { assert } from '../assert'
import { bound, install, isQueueable, matchesAny, nameOf, type CountOrFilter, type Target } from './support'

/** A mailable the fake saw, with its resolved recipients (PendingMail's, else the envelope's) and subject. */
export class MailRecord<M extends Mailable = Mailable> {
  constructor(
    readonly mailable: M,
    readonly mailer: string | undefined,
    readonly to: Address[],
    readonly cc: Address[],
    readonly bcc: Address[],
    readonly subject: string | undefined,
    readonly queued: boolean,
    readonly delay: number | undefined,
  ) {}

  hasTo(address: MailRecipient): boolean {
    return includes(this.to, address)
  }

  hasCc(address: MailRecipient): boolean {
    return includes(this.cc, address)
  }

  hasBcc(address: MailRecipient): boolean {
    return includes(this.bcc, address)
  }

  hasSubject(subject: string): boolean {
    return this.subject === subject
  }
}

type Filter<M extends Mailable> = (mailable: M, mail: MailRecord<M>) => boolean
interface Overrides {
  to: Address[]
  cc: Address[]
  bcc: Address[]
}

/**
 * Laravel's Mail::fake(): records what would have been sent or queued. Queueable mailables (the Queue/Bus
 * protocol's rule) sent with send() count as queued, like the real Mailer. Nothing is rendered or delivered.
 */
export class MailFake implements MailManager {
  readonly records: MailRecord[] = []

  constructor(readonly manager: MailManager | undefined = undefined) {}

  static fake(): MailFake {
    const current = bound(MailManager)
    return install(MailManager, new MailFake(current instanceof MailFake ? current.manager : current))
  }

  // MailManager ----------------------------------------------------------------------------------------------

  mailer(name?: string): Mailer {
    return {
      to: (recipients) => this.pending(name, recipients),
      send: (mailable) => this.sendVia(name, mailable, empty()),
      sendNow: (mailable) => this.sendNowVia(name, mailable, empty()),
      queue: (mailable) => this.queueVia(name, mailable, empty(), undefined),
    }
  }

  to(recipients: MailRecipient | MailRecipient[]): PendingMail {
    return this.pending(undefined, recipients)
  }

  send(mailable: Mailable): Promise<SentMessage | undefined> {
    return this.sendVia(undefined, mailable, empty())
  }

  /** Recorded as sent, never queued, like the real sendNow(). */
  sendNow(mailable: Mailable): Promise<SentMessage | undefined> {
    return this.sendNowVia(undefined, mailable, empty())
  }

  queue(mailable: Mailable): Promise<void> {
    return this.queueVia(undefined, mailable, empty(), undefined)
  }

  extend(_transport: string, _factory: (config: Record<string, unknown>) => MailTransport): void {}

  // Assertions ---------------------------------------------------------------------------------------------

  /** Sent (not queued) at least once; a number asserts the count; a filter gets (mailable, record). */
  assertSent<M extends Mailable>(mailable: Target<M>, callback?: CountOrFilter<[M, MailRecord<M>]>): void {
    if (typeof callback === 'number') return this.assertSentTimes(mailable, callback)
    const hint = this.queued(mailable).length > 0 ? '\n\nThe mailable was queued: did you mean assertQueued()?' : ''
    assert(this.sent(mailable, callback).length > 0, `The expected [${nameOf(mailable)}] mailable was not sent.${hint}`)
  }

  assertSentTimes<M extends Mailable>(mailable: Target<M>, times = 1): void {
    const count = this.sent(mailable).length
    assert(count === times, `The expected [${nameOf(mailable)}] mailable was sent ${count} times instead of ${times} times.`, { actual: count, expected: times })
  }

  assertNotSent<M extends Mailable>(mailable: Target<M>, callback?: Filter<M>): void {
    assert(this.sent(mailable, callback).length === 0, `The unexpected [${nameOf(mailable)}] mailable was sent.`)
  }

  assertNothingSent(): void {
    const names = this.records.filter((record) => !record.queued).map((record) => nameOf(record.mailable))
    assert(names.length === 0, `The following mailables were sent unexpectedly:\n\n- ${names.join('\n- ')}`)
  }

  assertSentCount(count: number): void {
    const actual = this.records.filter((record) => !record.queued).length
    assert(actual === count, `The total number of mailables sent was ${actual} instead of ${count}.`, { actual, expected: count })
  }

  assertQueued<M extends Mailable>(mailable: Target<M>, callback?: CountOrFilter<[M, MailRecord<M>]>): void {
    if (typeof callback === 'number') {
      const count = this.queued(mailable).length
      assert(count === callback, `The expected [${nameOf(mailable)}] mailable was queued ${count} times instead of ${callback} times.`, { actual: count, expected: callback })
      return
    }
    assert(this.queued(mailable, callback).length > 0, `The expected [${nameOf(mailable)}] mailable was not queued.`)
  }

  assertNotQueued<M extends Mailable>(mailable: Target<M>, callback?: Filter<M>): void {
    assert(this.queued(mailable, callback).length === 0, `The unexpected [${nameOf(mailable)}] mailable was queued.`)
  }

  assertNothingQueued(): void {
    const names = this.records.filter((record) => record.queued).map((record) => nameOf(record.mailable))
    assert(names.length === 0, `The following mailables were queued unexpectedly:\n\n- ${names.join('\n- ')}`)
  }

  assertQueuedCount(count: number): void {
    const actual = this.records.filter((record) => record.queued).length
    assert(actual === count, `The total number of mailables queued was ${actual} instead of ${count}.`, { actual, expected: count })
  }

  /** Sent or queued. */
  assertOutgoingCount(count: number): void {
    assert(this.records.length === count, `The total number of outgoing mailables was ${this.records.length} instead of ${count}.`, { actual: this.records.length, expected: count })
  }

  assertNothingOutgoing(): void {
    this.assertNothingSent()
    this.assertNothingQueued()
  }

  sent<M extends Mailable>(mailable: Target<M>, callback?: Filter<M>): M[] {
    return this.matching(mailable, false, callback)
  }

  queued<M extends Mailable>(mailable: Target<M>, callback?: Filter<M>): M[] {
    return this.matching(mailable, true, callback)
  }

  hasSent(mailable: Target<Mailable>): boolean {
    return this.sent(mailable).length > 0
  }

  hasQueued(mailable: Target<Mailable>): boolean {
    return this.queued(mailable).length > 0
  }

  // Internals ----------------------------------------------------------------------------------------------

  private pending(mailer: string | undefined, recipients: MailRecipient | MailRecipient[]): PendingMail {
    const overrides: Overrides = { to: addresses(recipients), cc: [], bcc: [] }
    const pending: PendingMail = {
      cc: (cc) => {
        overrides.cc.push(...addresses(cc))
        return pending
      },
      bcc: (bcc) => {
        overrides.bcc.push(...addresses(bcc))
        return pending
      },
      send: (mailable) => this.sendVia(mailer, mailable, overrides),
      sendNow: (mailable) => this.sendNowVia(mailer, mailable, overrides),
      queue: (mailable) => this.queueVia(mailer, mailable, overrides, undefined),
      later: (delay, mailable) => this.queueVia(mailer, mailable, overrides, delay),
    }
    return pending
  }

  private async sendVia(mailer: string | undefined, mailable: Mailable, overrides: Overrides): Promise<undefined> {
    await this.record(mailer, mailable, overrides, isQueueable(mailable), undefined)
    return undefined
  }

  private async sendNowVia(mailer: string | undefined, mailable: Mailable, overrides: Overrides): Promise<undefined> {
    await this.record(mailer, mailable, overrides, false, undefined)
    return undefined
  }

  private async queueVia(mailer: string | undefined, mailable: Mailable, overrides: Overrides, delay: number | undefined): Promise<void> {
    await this.record(mailer, mailable, overrides, true, delay)
  }

  private async record(mailer: string | undefined, mailable: Mailable, overrides: Overrides, queued: boolean, delay: number | undefined): Promise<void> {
    const envelope = await mailable.envelope()
    const to = overrides.to.length > 0 ? overrides.to : addresses(envelope.to ?? [])
    const cc = [...addresses(envelope.cc ?? []), ...overrides.cc]
    const bcc = [...addresses(envelope.bcc ?? []), ...overrides.bcc]
    this.records.push(new MailRecord(mailable, mailer, to, cc, bcc, envelope.subject, queued, delay))
  }

  private matching<M extends Mailable>(mailable: Target<M>, queued: boolean, callback?: Filter<M>): M[] {
    return (this.records as unknown as Array<MailRecord<M>>)
      .filter((record) => record.queued === queued && matchesAny(record.mailable, [mailable]) && (callback === undefined || callback(record.mailable, record)))
      .map((record) => record.mailable)
  }
}

function empty(): Overrides {
  return { to: [], cc: [], bcc: [] }
}

/** MailRecipient(s) → Address[] (strings, Address objects, or anything with email + name, such as a User model). */
export function addresses(recipients: MailRecipient | MailRecipient[]): Address[] {
  return [recipients].flat().map((recipient) => {
    if (typeof recipient === 'string') return { address: recipient }
    if ('address' in recipient) return recipient.name === undefined ? { address: recipient.address } : { address: recipient.address, name: recipient.name }
    return recipient.name === undefined ? { address: recipient.email } : { address: recipient.email, name: recipient.name }
  })
}

function includes(list: Address[], recipient: MailRecipient): boolean {
  const [wanted] = addresses(recipient)
  return list.some((address) => address.address === wanted!.address && (wanted!.name === undefined || address.name === wanted!.name))
}
