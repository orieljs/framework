import { BatchRepository, BusDispatcher, ConfigRepository, QueueManager as QueueManagerToken, type Job } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { Batch, DatabaseBatchRepository, QueueManager } from '@orieljs/queue'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { makeContainer } from './support/fixtures'

const log: string[] = []
let container: Container
let db: FakeDatabaseManager
let repository: DatabaseBatchRepository
let manager: QueueManager

class Work {
  constructor(
    public n: number,
    public fail = false,
  ) {}
  batchId?: string
  handle() {
    if (this.fail) throw new Error(`job ${this.n} failed`)
    log.push(`work ${this.n}`)
  }
}

class Callback {
  constructor(public label: string) {}
  batchId?: string
  handle() {
    log.push(`${this.label} ${this.batchId ? 'with batch' : 'without batch'}`)
  }
}

const options = (overrides: Partial<Parameters<DatabaseBatchRepository['store']>[0]> = {}) => ({
  name: 'Import',
  then: [new Callback('then')],
  catch: [new Callback('catch')],
  finally: [new Callback('finally')],
  allowFailures: false,
  ...overrides,
})

/** Pushes jobs as Bus's PendingBatch does: totals first, then each job with its batchId. */
async function dispatchBatch(batch: Batch, jobs: Work[]): Promise<void> {
  await repository.incrementTotalJobs(batch.id, jobs.length)
  for (const job of jobs) await manager.push(Object.assign(job, { batchId: batch.id })).catch(() => {})
}

beforeEach(() => {
  log.length = 0
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 8, 25, 10, 0, 0))
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  repository = new DatabaseBatchRepository(container, () => db.connection(), 'job_batches')
  container.instance(BatchRepository, repository)
  container.instance(ConfigRepository, new Repository({ queue: { default: 'sync', connections: { sync: { driver: 'sync' } } } }))
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('store() and find()', () => {
  test('stores a row with Laravel\'s job_batches columns', async () => {
    const batch = await repository.store(options({ connection: 'redis', queue: 'imports' }))
    const [row] = db.rows('job_batches')
    expect(row).toMatchObject({
      id: batch.id,
      name: 'Import',
      total_jobs: 0,
      pending_jobs: 0,
      failed_jobs: 0,
      failed_job_ids: '[]',
      created_at: Date.UTC(2026, 8, 25, 10, 0, 0) / 1000,
      cancelled_at: null,
      finished_at: null,
    })
    const stored = JSON.parse(String(row!.options))
    expect(stored).toMatchObject({ allowFailures: false, connection: 'redis', queue: 'imports' })
    expect(stored.then[0]).toMatchObject({ job: 'Callback', data: { label: 'then' } })
    expect(batch).toBeInstanceOf(Batch)
    expect(batch).toMatchObject({ name: 'Import', totalJobs: 0, pendingJobs: 0, failedJobs: 0 })
    expect(batch.createdAt).toEqual(new Date(Date.UTC(2026, 8, 25, 10, 0, 0)))
    expect(batch.progress()).toBe(0)
    expect(batch.finished()).toBe(false)
    expect(await repository.find('missing')).toBeUndefined()
  })
})

describe('bookkeeping', () => {
  test('all jobs succeed: progress climbs, then and finally run once, the batch finishes', async () => {
    const batch = await repository.store(options())
    const progress: number[] = []
    class Tracked extends Work {
      override async handle() {
        super.handle()
        progress.push((await repository.find(this.batchId!))!.progress())
      }
    }
    await dispatchBatch(batch, [new Tracked(1), new Tracked(2), new Tracked(3)])
    const fresh = (await repository.find(batch.id))!
    expect(log).toEqual(['work 1', 'work 2', 'work 3', 'then with batch', 'finally with batch'])
    expect(progress).toEqual([0, 33, 67]) // measured inside handle(), before the job is recorded
    expect(fresh).toMatchObject({ totalJobs: 3, pendingJobs: 0, failedJobs: 0 })
    expect(fresh.progress()).toBe(100)
    expect(fresh.finished()).toBe(true)
    expect(fresh.cancelled()).toBe(false)
  })

  test('a failure cancels the batch, runs catch once, and finally once every job has run', async () => {
    const batch = await repository.store(options())
    await dispatchBatch(batch, [new Work(1), new Work(2, true), new Work(3, true), new Work(4)])
    const fresh = (await repository.find(batch.id))!
    expect(log).toEqual(['work 1', 'catch with batch', 'work 4', 'finally with batch'])
    expect(fresh).toMatchObject({ totalJobs: 4, pendingJobs: 2, failedJobs: 2 })
    expect(fresh.failedJobIds).toHaveLength(2)
    expect(fresh.cancelled()).toBe(true)
    expect(fresh.finished()).toBe(true)
    expect(fresh.hasFailures()).toBe(true)
  })

  test('allowFailures() keeps the batch running', async () => {
    const batch = await repository.store(options({ allowFailures: true }))
    await dispatchBatch(batch, [new Work(1, true), new Work(2)])
    const fresh = (await repository.find(batch.id))!
    expect(fresh.cancelled()).toBe(false)
    expect(log).toEqual(['catch with batch', 'work 2', 'finally with batch'])
  })

  test('a retried job that succeeds is removed from failed_job_ids', async () => {
    const batch = await repository.store(options({ allowFailures: true, then: [], catch: [], finally: [] }))
    await repository.incrementTotalJobs(batch.id, 1)
    await repository.recordFailedJob(batch.id, 'job-1', new Error('x'))
    expect((await repository.find(batch.id))!.failedJobIds).toEqual(['job-1'])
    await repository.recordSuccessfulJob(batch.id, 'job-1')
    expect((await repository.find(batch.id))!).toMatchObject({ pendingJobs: 0, failedJobs: 1, failedJobIds: [] })
  })

  test('callbacks go through the BusDispatcher when it is bound', async () => {
    const dispatched: Job[] = []
    container.instance(BusDispatcher, { dispatch: async (job: Job) => void dispatched.push(job) } as never)
    const batch = await repository.store(options())
    await dispatchBatch(batch, [new Work(1)])
    expect(dispatched.map((job) => (job as Callback).label)).toEqual(['then', 'finally'])
    expect((dispatched[0] as Callback).batchId).toBe(batch.id)
  })
})

describe("callbacks on the batch's connection", () => {
  test("a batch's then, catch and finally go to the batch's connection and queue", async () => {
    const dispatched: Job[] = []
    container.instance(BusDispatcher, { dispatch: async (job: Job) => void dispatched.push(job) } as never)
    const succeeded = await repository.store(options({ connection: 'redis', queue: 'imports' }))
    await dispatchBatch(succeeded, [new Work(1)])
    const failing = await repository.store(options({ connection: 'redis', queue: 'imports' }))
    await dispatchBatch(failing, [new Work(2, true)])
    expect(dispatched.map((job) => [(job as Callback).label, job.connection, job.queue])).toEqual([
      ['then', 'redis', 'imports'],
      ['finally', 'redis', 'imports'],
      ['catch', 'redis', 'imports'],
      ['finally', 'redis', 'imports'],
    ])
  })
})

describe('cancel() and delete()', () => {
  test('cancel() marks the batch cancelled and finished; delete() removes it', async () => {
    const batch = await repository.store(options())
    await batch.cancel()
    const fresh = (await batch.fresh())!
    expect(fresh.cancelled()).toBe(true)
    expect(fresh.finished()).toBe(true)
    await (fresh as Batch).delete()
    expect(await repository.find(batch.id)).toBeUndefined()
  })
})
