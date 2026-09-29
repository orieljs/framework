import { BusDispatcher as BusDispatcherToken, type BusDispatcher, type Job, type Mailable } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { QueuedMailSender, SendQueuedMailable, SHOULD_QUEUE } from '@orieljs/mail'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const mailable: Mailable = { envelope: async () => ({}), content: async () => ({}) }

test('handle() delivers through the injected QueuedMailSender, carrying mailerName and recipient overrides', async () => {
  const sendNow = vi.fn().mockResolvedValue({ messageId: 'x', message: {} })
  const container = new Container()
  container.instance(QueuedMailSender, { sendNow })
  Container.setInstance(container)

  const job = new SendQueuedMailable('smtp', mailable, [{ address: 'a@x.com' }])
  await job.handle()

  expect(sendNow).toHaveBeenCalledWith('smtp', mailable, { to: [{ address: 'a@x.com' }], cc: undefined, bcc: undefined })
})

test('delay defaults to undefined and is settable (MailerImpl.later() sets it before dispatching)', () => {
  const job = new SendQueuedMailable(undefined, mailable)
  expect(job.delay).toBeUndefined()
  job.delay = 30
  expect(job.delay).toBe(30)
})

test('carries SHOULD_QUEUE on its own prototype, so BusDispatcher.dispatch() actually enqueues it', () => {
  const job = new SendQueuedMailable(undefined, mailable) as unknown as Record<PropertyKey, unknown>
  expect(job[SHOULD_QUEUE]).toBe(true)
})

test('a protocol-faithful fake BusDispatcher defers it instead of running it inline', async () => {
  const sendNow = vi.fn().mockResolvedValue({ messageId: 'x', message: {} })
  const container = new Container()
  container.instance(QueuedMailSender, { sendNow })
  const dispatched: Job[] = []
  const dispatcher: BusDispatcher = {
    dispatch: async (job: Job) => {
      const record = job as unknown as Record<PropertyKey, unknown>
      if (record[SHOULD_QUEUE] === true) {
        dispatched.push(job)
        return undefined
      }
      return job.handle()
    },
  } as unknown as BusDispatcher
  container.instance(BusDispatcherToken, dispatcher)
  Container.setInstance(container)

  const job = new SendQueuedMailable('smtp', mailable)
  await container.make(BusDispatcherToken).dispatch(job)

  expect(dispatched).toEqual([job])
  expect(sendNow).not.toHaveBeenCalled() // deferred, not run inline — proves the marker actually worked
})

test('copies connection/queue/delay/tries/backoff/timeout/failOnTimeout/deleteWhenMissingModels from the mailable, when set, so Queue honours them', () => {
  const queueableMailable: Mailable = Object.assign(
    { envelope: async () => ({}), content: async () => ({}) },
    { connection: 'redis', queue: 'emails', delay: 60, tries: 5, backoff: [10, 30], timeout: 20, failOnTimeout: true, deleteWhenMissingModels: true },
  )
  const job = new SendQueuedMailable(undefined, queueableMailable) as unknown as Record<PropertyKey, unknown>
  expect(job.connection).toBe('redis')
  expect(job.queue).toBe('emails')
  expect(job.delay).toBe(60)
  expect(job.tries).toBe(5)
  expect(job.backoff).toEqual([10, 30])
  expect(job.timeout).toBe(20)
  expect(job.failOnTimeout).toBe(true)
  expect(job.deleteWhenMissingModels).toBe(true)
})

test('a plain mailable with none of those fields leaves them unset on the job', () => {
  const job = new SendQueuedMailable(undefined, mailable) as unknown as Record<PropertyKey, unknown>
  expect('connection' in job).toBe(false)
  expect('queue' in job).toBe(false)
  expect('delay' in job).toBe(false)
  expect('tries' in job).toBe(false)
  expect('failOnTimeout' in job).toBe(false)
  expect('deleteWhenMissingModels' in job).toBe(false)
})

class InvoiceMail {
  failures: unknown[] = []
  async envelope() {
    return {}
  }
  async content() {
    return {}
  }
  async failed(error: unknown) {
    this.failures.push(error)
  }
  retryUntil() {
    return new Date('2030-01-01T00:00:00Z')
  }
  middleware() {
    return ['throttle']
  }
}

test('failed() forwards the error to the mailable', async () => {
  const invoice = new InvoiceMail()
  const error = new Error('smtp down')
  await new SendQueuedMailable(undefined, invoice).failed(error)
  expect(invoice.failures).toEqual([error])
})

test('failed() does nothing when the mailable has no failed()', async () => {
  await expect(new SendQueuedMailable(undefined, mailable).failed(new Error('x'))).resolves.toBeUndefined()
})

test("displayName() is the mailable's class name, so queue:failed shows it instead of the wrapper", () => {
  expect(new SendQueuedMailable(undefined, new InvoiceMail()).displayName()).toBe('InvoiceMail')
})

test("retryUntil() and middleware() return the mailable's values, or nothing when it has none", () => {
  const job = new SendQueuedMailable(undefined, new InvoiceMail())
  expect(job.retryUntil()).toEqual(new Date('2030-01-01T00:00:00Z'))
  expect(job.middleware()).toEqual(['throttle'])

  const plain = new SendQueuedMailable(undefined, mailable)
  expect(plain.retryUntil()).toBeUndefined()
  expect(plain.middleware()).toEqual([])
})
