import {
  BusDispatcher as BusDispatcherToken,
  type Address,
  type BusDispatcher,
  type Job,
  type Mailable,
  type MailTransport,
  type OutgoingMessage,
  type SentMessage,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  MailerImpl,
  MailQueueUnavailableError,
  MissingRecipientError,
  SHOULD_QUEUE,
  type QueuedMailableFactory,
} from '@orieljs/mail'
import { afterEach, describe, expect, test, vi } from 'vitest'

const from: Address = { address: 'hello@example.com', name: 'Example' }

class FakeTransport implements MailTransport {
  readonly sent: OutgoingMessage[] = []
  async send(message: OutgoingMessage): Promise<SentMessage> {
    this.sent.push(message)
    return { messageId: 'fake-id', message }
  }
}

class FakeMailable implements Mailable {
  constructor(private readonly fields: Record<string, unknown> = {}) {
    Object.assign(this, fields)
  }
  async envelope() {
    return { subject: 'Hi', to: [{ address: 'ann@example.com' }] }
  }
  async content() {
    return { htmlString: '<p>Hi</p>' }
  }
  async attachments() {
    return []
  }
}

// Mirrors what the real SendQueuedMailable does: marks its own prototype queueable per the Queue/Bus
// protocol, so the protocol-faithful fake BusDispatcher below actually "queues" (defers) it.
class FakeJob implements Job {
  delay?: number
  constructor(readonly mailerName: string | undefined, readonly mailable: Mailable, readonly overrides?: unknown) {}
  handle() {}
}
;(FakeJob.prototype as unknown as Record<PropertyKey, unknown>)[SHOULD_QUEUE] = true
const makeQueuedJob: QueuedMailableFactory = (name, mailable, overrides) => new FakeJob(name, mailable, overrides)

/**
 * A protocol-faithful fake: real `BusDispatcher.dispatch(job)` "Queues it when the job is queueable... otherwise
 * runs it now" (the contract's own words) — it re-decides on the job it's actually handed, it doesn't trust the
 * caller. So this fake only records (defers) a job carrying SHOULD_QUEUE; anything else it runs immediately,
 * exactly like the real dispatcher would. This is what catches a wrapper job that forgot to mark itself queueable.
 */
function bootWithBus(): { dispatcher: BusDispatcher; dispatch: ReturnType<typeof vi.fn> } {
  const dispatch = vi.fn(async (job: Job) => {
    const record = job as unknown as Record<PropertyKey, unknown>
    if (record[SHOULD_QUEUE] === true) return undefined
    return job.handle()
  })
  const dispatcher = { dispatch } as unknown as BusDispatcher
  const container = new Container()
  container.instance(BusDispatcherToken, dispatcher)
  Container.setInstance(container)
  return { dispatcher, dispatch }
}

afterEach(() => Container.setInstance(undefined))

describe('sendNow', () => {
  test('renders and delivers through the transport, filling in the default from', async () => {
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    const sent = await mailer.sendNow(new FakeMailable())
    expect(sent?.message).toMatchObject({ from, to: [{ address: 'ann@example.com' }], subject: 'Hi', html: '<p>Hi</p>' })
  })

  test('envelope().from wins over the mailer default', async () => {
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    class WithFrom extends FakeMailable {
      override async envelope() {
        return { ...(await super.envelope()), from: { address: 'other@example.com' } }
      }
    }
    const sent = await mailer.sendNow(new WithFrom())
    expect(sent?.message.from).toEqual({ address: 'other@example.com' })
  })

  test('no recipients at all throws MissingRecipientError', async () => {
    const mailer = new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob)
    class Empty implements Mailable {
      async envelope() {
        return {}
      }
      async content() {
        return {}
      }
    }
    await expect(mailer.sendNow(new Empty())).rejects.toThrow(MissingRecipientError)
  })

  test('recipient overrides: to replaces, cc/bcc append', async () => {
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    class WithCc extends FakeMailable {
      override async envelope() {
        return { ...(await super.envelope()), cc: [{ address: 'own-cc@example.com' }] }
      }
    }
    const sent = await mailer.sendNow(new WithCc(), {
      to: [{ address: 'override@example.com' }],
      cc: [{ address: 'extra-cc@example.com' }],
    })
    expect(sent?.message.to).toEqual([{ address: 'override@example.com' }])
    expect(sent?.message.cc).toEqual([{ address: 'own-cc@example.com' }, { address: 'extra-cc@example.com' }])
  })
})

describe('send() queueability', () => {
  test('a plain mailable with no ShouldQueue fields sends immediately', async () => {
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    const sent = await mailer.send(new FakeMailable())
    expect(sent).toBeDefined()
    expect(transport.sent).toHaveLength(1)
  })

  test('a mailable with a ShouldQueue field is queued instead of sent, and returns undefined', async () => {
    const { dispatch } = bootWithBus()
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    const mailable = new FakeMailable({ queue: 'emails' })
    const result = await mailer.send(mailable)
    expect(result).toBeUndefined()
    expect(transport.sent).toHaveLength(0)
    expect(dispatch).toHaveBeenCalledOnce()
    expect((dispatch.mock.calls[0]?.[0] as FakeJob).mailable).toBe(mailable)
  })

  test('a mailable with a uniqueId() method is also treated as queueable', async () => {
    const { dispatch } = bootWithBus()
    const mailable = Object.assign(new FakeMailable(), { uniqueId: () => 'x' })
    await new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob).send(mailable)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test('a mailable with a retryUntil() method is also treated as queueable (Queue/Bus protocol)', async () => {
    const { dispatch } = bootWithBus()
    const mailable = Object.assign(new FakeMailable(), { retryUntil: () => Date.now() + 1000 })
    await new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob).send(mailable)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test('a mailable carrying Symbol.for("oriel:bus.shouldQueue") is treated as queueable, with no ShouldQueue fields at all', async () => {
    const { dispatch } = bootWithBus()
    const mailable = new FakeMailable()
    ;(mailable as unknown as Record<PropertyKey, unknown>)[SHOULD_QUEUE] = true
    const transport = new FakeTransport()
    const result = await new MailerImpl('smtp', transport, from, makeQueuedJob).send(mailable)
    expect(result).toBeUndefined()
    expect(transport.sent).toHaveLength(0)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test('queueing with no BusDispatcher bound throws MailQueueUnavailableError', async () => {
    const mailer = new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob)
    await expect(mailer.send(new FakeMailable({ queue: 'emails' }))).rejects.toThrow(MailQueueUnavailableError)
  })
})

describe('queue()/later()', () => {
  test('queue() always dispatches, even for a plain mailable', async () => {
    const { dispatch } = bootWithBus()
    const mailable = new FakeMailable()
    await new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob).queue(mailable)
    expect(dispatch).toHaveBeenCalledOnce()
    expect((dispatch.mock.calls[0]?.[0] as FakeJob).mailable).toBe(mailable)
  })

  test('later() dispatches a job with delay set', async () => {
    const { dispatch } = bootWithBus()
    await new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob).later(30, new FakeMailable())
    expect((dispatch.mock.calls[0]?.[0] as FakeJob).delay).toBe(30)
  })
})

describe('to()/PendingMail', () => {
  test('to() replaces recipients; cc()/bcc() are additive; send() still applies the queueability check', async () => {
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    await mailer.to('override@example.com').cc('cc1@example.com').bcc('bcc1@example.com').send(new FakeMailable())
    expect(transport.sent[0]).toMatchObject({
      to: [{ address: 'override@example.com' }],
      cc: [{ address: 'cc1@example.com' }],
      bcc: [{ address: 'bcc1@example.com' }],
    })
  })

  test('PendingMail.queue()/later() carry the recipient overrides through to the job', async () => {
    const { dispatch } = bootWithBus()
    const mailer = new MailerImpl('smtp', new FakeTransport(), from, makeQueuedJob)
    await mailer.to('override@example.com').queue(new FakeMailable())
    expect((dispatch.mock.calls[0]?.[0] as FakeJob).overrides).toMatchObject({ to: [{ address: 'override@example.com' }] })
  })

  test('a queueable mailable sent via to() is queued, not sent, and still carries the overrides', async () => {
    const { dispatch } = bootWithBus()
    const transport = new FakeTransport()
    const mailer = new MailerImpl('smtp', transport, from, makeQueuedJob)
    const result = await mailer.to('override@example.com').send(new FakeMailable({ queue: 'emails' }))
    expect(result).toBeUndefined()
    expect(transport.sent).toHaveLength(0)
    expect((dispatch.mock.calls[0]?.[0] as FakeJob).overrides).toMatchObject({ to: [{ address: 'override@example.com' }] })
  })
})
