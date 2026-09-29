import { BusDispatcher, QueueManager, type Application, type Batch, type Job, type PendingBatch, type PendingChain } from '@orieljs/contracts'
import { BusFake, isQueueable, SHOULD_QUEUE } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class SendInvoice implements Job {
  constructor(readonly invoiceId = 1) {}
  handle() {}
}
class ChargeCard implements Job {
  handle() {}
}
class Notify implements Job {
  constructor(readonly to = 'a') {}
  handle() {}
}

/** A stand-in for Bus's dispatcher: runs jobs now, and after-response jobs when flushed (as Bus's terminating callback does). */
class RealBus implements BusDispatcher {
  readonly ran: Job[] = []
  readonly deferred: Job[] = []
  async dispatch(job: Job) { this.ran.push(job); return job.handle() }
  async dispatchSync(job: Job) { return this.dispatch(job) }
  dispatchAfterResponse(job: Job) { this.deferred.push(job) }
  async flushAfterResponse() { for (const job of this.deferred.splice(0)) await this.dispatch(job) }
  chain(jobs: Job[]): PendingChain {
    const pending: PendingChain = { onConnection: () => pending, onQueue: () => pending, catch: () => pending, dispatch: async () => void this.ran.push(...jobs) }
    return pending
  }
  batch(): PendingBatch { throw new Error('not used') }
  async findBatch(): Promise<Batch | undefined> { return undefined }
}

class BusTest extends KernelTest {
  real = new RealBus()
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.real = new RealBus()
    app.instance(BusDispatcher, this.real)
  }
}

const t = BusTest.boot()
const bus = () => t.app.make(BusDispatcher)

describe('BusFake', () => {
  test('records dispatch, dispatchSync and dispatchAfterResponse instead of running them', async () => {
    const fake = BusFake.fake()
    await bus().dispatch(new SendInvoice(5))
    await bus().dispatchSync(new ChargeCard())
    bus().dispatchAfterResponse(new Notify())
    expect(t.real.ran).toEqual([])
    fake.assertDispatched(SendInvoice)
    fake.assertDispatched(SendInvoice, (job) => job.invoiceId === 5)
    fake.assertDispatched(ChargeCard) // any kind of dispatch counts
    fake.assertDispatchedTimes(SendInvoice, 1)
    fake.assertDispatched(SendInvoice, 1)
    fake.assertDispatchedSync(ChargeCard)
    fake.assertDispatchedSync(ChargeCard, 1)
    fake.assertNotDispatchedSync(SendInvoice)
    fake.assertDispatchedAfterResponse(Notify)
    fake.assertNotDispatchedAfterResponse(SendInvoice)
    fake.assertNotDispatched(SendInvoice, (job) => job.invoiceId === 6)
    expect(fake.dispatched(SendInvoice)).toEqual([new SendInvoice(5)])
    expect(fake.hasDispatched(ChargeCard)).toBe(false) // dispatched() is the async dispatch list, like Laravel
    expect(() => fake.assertDispatched(Notify, (job) => job.to === 'z')).toThrow('The expected [Notify] job was not dispatched.')
    expect(() => fake.assertDispatchedTimes(SendInvoice, 3)).toThrow('pushed 1 times instead of 3 times')
    expect(() => fake.assertNothingDispatched()).toThrow('The following jobs were dispatched unexpectedly:\n\n- SendInvoice\n- ChargeCard\n- Notify')
  })

  test('chains: the first job is dispatched with the rest as its chain', async () => {
    const fake = BusFake.fake()
    await bus().chain([new SendInvoice(1), new ChargeCard(), new Notify('b')]).dispatch()
    fake.assertChained([SendInvoice, ChargeCard, Notify])
    fake.assertChained([new SendInvoice(1), ChargeCard, new Notify('b')])
    await bus().chain([new Notify('q'), new ChargeCard()]).onConnection('redis').onQueue('billing').dispatch()
    expect(fake.dispatched(Notify)[0]).toMatchObject({ to: 'q', connection: 'redis', queue: 'billing' })
    expect(() => fake.assertChained([SendInvoice, Notify])).toThrow('The expected chain [SendInvoice, Notify] was not dispatched.')
    expect(() => fake.assertChained([SendInvoice, ChargeCard, new Notify('c')])).toThrow('was not dispatched')
    await bus().dispatch(new SendInvoice(2))
    fake.assertDispatchedWithoutChain(SendInvoice, (job) => job.invoiceId === 2)
    expect(() => fake.assertDispatchedWithoutChain(SendInvoice, (job) => job.invoiceId === 1)).toThrow('was dispatched with a chain')
  })

  test('batches are recorded with their options; findBatch finds them', async () => {
    const fake = BusFake.fake()
    fake.assertNothingBatched()
    const batch = await bus().batch([new SendInvoice(1), new SendInvoice(2)]).name('invoices').onQueue('billing').allowFailures().then(new Notify()).dispatch()
    expect(batch.totalJobs).toBe(2)
    expect(await bus().findBatch(batch.id)).toMatchObject({ id: batch.id, name: 'invoices' })
    fake.assertBatched((record) => record.name === 'invoices' && record.jobs.length === 2 && record.allowFailures && record.queue === 'billing')
    fake.assertBatchCount(1)
    expect(() => fake.assertBatched((record) => record.name === 'other')).toThrow('The expected batch was not dispatched.')
    expect(() => fake.assertNothingBatched()).toThrow('Batched jobs were dispatched unexpectedly.')
  })

  test('with a list, other jobs reach the real dispatcher', async () => {
    const fake = BusFake.fake([SendInvoice])
    await bus().dispatch(new SendInvoice())
    await bus().dispatch(new ChargeCard())
    expect(t.real.ran).toEqual([new ChargeCard()])
    fake.assertDispatched(SendInvoice)
    fake.assertNotDispatched(ChargeCard)
    const except = BusFake.fakeExcept(ChargeCard)
    await bus().dispatch(new ChargeCard())
    except.assertNothingDispatched()
    expect(except.dispatcher).toBe(t.real)
  })

  test('an after-response job it does not fake still runs when Bus flushes at terminate', async () => {
    const fake = BusFake.fake([SendInvoice])
    bus().dispatchAfterResponse(new Notify('b'))
    bus().dispatchAfterResponse(new SendInvoice())
    expect(t.real.ran).toEqual([])
    // Bus's terminating callback resolves the bound dispatcher, which is the fake, and calls flushAfterResponse().
    await (bus() as BusFake).flushAfterResponse()
    expect(t.real.ran).toEqual([new Notify('b')])
    fake.assertDispatchedAfterResponse(SendInvoice)
    await new BusFake(undefined).flushAfterResponse() // nothing underneath: a no-op
  })

  test('the Queueable rule from the Queue/Bus protocol', () => {
    class Marked implements Job {
      handle() {}
    }
    Object.defineProperty(Marked.prototype, SHOULD_QUEUE, { value: true })
    expect(isQueueable(new Marked())).toBe(true)
    expect(isQueueable(Object.assign(new ChargeCard(), { queue: 'x' }))).toBe(true)
    expect(isQueueable({ handle() {}, uniqueId: () => '1' })).toBe(true)
    expect(isQueueable({ handle() {}, retryUntil: () => new Date() })).toBe(true)
    expect(isQueueable(new ChargeCard())).toBe(false)
    expect(isQueueable(undefined)).toBe(false)
    expect(isQueueable(ChargeCard)).toBe(false) // the class itself: the rule is read on instances
    expect(t.app.bound(QueueManager)).toBe(false)
  })
})
