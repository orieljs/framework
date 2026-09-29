import { DatabaseFailedJobProvider, JOBS_TABLE_MIGRATION, NullFailedJobProvider, createPayload, formatTimestamp } from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

class Invoice {
  constructor(public id: number) {}
  handle() {}
}

let db: FakeDatabaseManager
let provider: DatabaseFailedJobProvider
const registry = new ClassRegistry()

beforeEach(() => {
  db = new FakeDatabaseManager()
  provider = new DatabaseFailedJobProvider(() => db.connection(), 'failed_jobs')
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 8, 25, 10, 0, 0))
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('DatabaseFailedJobProvider (database-uuids)', () => {
  test('log() stores Laravel\'s columns and returns the payload uuid', async () => {
    const payload = createPayload(new Invoice(1), registry)
    const id = await provider.log('database', 'default', payload, new Error('Card declined'))
    expect(id).toBe(payload.uuid)
    const [row] = db.rows('failed_jobs')
    expect(row).toMatchObject({ uuid: payload.uuid, connection: 'database', queue: 'default' })
    expect(String(row!.exception)).toContain('Error: Card declined')
    expect(String(row!.failed_at)).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    expect(JSON.parse(String(row!.payload))).toMatchObject({ job: 'Invoice', data: { id: 1 } })
  })

  test('all() lists newest first; find(), forget() and flush() use the uuid', async () => {
    const first = createPayload(new Invoice(1), registry)
    const second = createPayload(new Invoice(2), registry)
    await provider.log('database', 'default', first, new Error('one'))
    await provider.log('redis', 'emails', second, 'two')

    const all = await provider.all()
    expect(all.map((job) => job.id)).toEqual([second.uuid, first.uuid])
    expect(all[0]).toMatchObject({ connection: 'redis', queue: 'emails', exception: 'two' })
    expect(all[0]!.payload).toEqual(second)
    expect(all[0]!.failedAt).toBeInstanceOf(Date)

    expect((await provider.find(first.uuid))?.payload.data).toEqual({ id: 1 })
    expect(await provider.find('missing')).toBeUndefined()
    expect(await provider.forget(first.uuid)).toBe(true)
    expect(await provider.forget(first.uuid)).toBe(false)
    await provider.flush()
    expect(await provider.all()).toEqual([])
  })

  test('formatTimestamp() writes UTC without a zone, and failedAt reads it back', async () => {
    expect(formatTimestamp(new Date(Date.UTC(2026, 8, 25, 10, 0, 0)))).toBe('2026-09-25 10:00:00')
    const payload = createPayload(new Invoice(3), registry)
    await provider.log('database', 'default', payload, new Error('x'))
    expect((await provider.find(payload.uuid))?.failedAt.toISOString()).toBe('2026-09-25T10:00:00.000Z')
  })
})

test('NullFailedJobProvider forgets everything', async () => {
  const provider = new NullFailedJobProvider()
  expect(await provider.log()).toBe('')
  expect(await provider.all()).toEqual([])
  expect(await provider.find()).toBeUndefined()
  expect(await provider.forget()).toBe(false)
})

describe('JOBS_TABLE_MIGRATION', () => {
  /** Runs the migration text against a recording Schema, so the columns are checked as code, not by regex. */
  async function run(direction: 'up' | 'down'): Promise<string[]> {
    const calls: string[] = []
    const recorder = (prefix: string): unknown =>
      new Proxy(
        {},
        {
          get: (_target, method: string) => (...args: unknown[]) => {
            calls.push(`${prefix}${method}(${args.map((a) => JSON.stringify(a)).join(', ')})`)
            return recorder(`${prefix}${method}(${args.map((a) => JSON.stringify(a)).join(', ')}).`)
          },
        },
      )
    const Schema = {
      create: async (table: string, build: (t: unknown) => void) => {
        calls.push(`create ${table}`)
        build(recorder('  '))
      },
      dropIfExists: async (table: string) => void calls.push(`drop ${table}`),
    }
    const source = JOBS_TABLE_MIGRATION.replace(/^import .*\n/, '').replace('export default class', 'return class')
    const Migration = class {}
    const MigrationClass = new Function('Migration', 'Schema', source)(Migration, Schema) as new () => Record<string, () => Promise<void>>
    await new MigrationClass()[direction]!()
    return calls.filter((call) => !call.includes(').'))
  }

  test('creates Laravel 11\'s jobs, job_batches and failed_jobs tables', async () => {
    const calls = await run('up')
    expect(calls).toEqual([
      'create jobs',
      '  id()',
      '  string("queue")',
      '  longText("payload")',
      '  unsignedTinyInteger("attempts")',
      '  unsignedInteger("reserved_at")',
      '  unsignedInteger("available_at")',
      '  unsignedInteger("created_at")',
      'create job_batches',
      '  string("id")',
      '  string("name")',
      '  integer("total_jobs")',
      '  integer("pending_jobs")',
      '  integer("failed_jobs")',
      '  longText("failed_job_ids")',
      '  mediumText("options")',
      '  integer("cancelled_at")',
      '  integer("created_at")',
      '  integer("finished_at")',
      'create failed_jobs',
      '  id()',
      '  string("uuid")',
      '  text("connection")',
      '  text("queue")',
      '  longText("payload")',
      '  longText("exception")',
      '  timestamp("failed_at")',
    ])
    expect(JOBS_TABLE_MIGRATION).toContain(`t.string('queue').index()`)
    expect(JOBS_TABLE_MIGRATION).toContain(`t.unsignedInteger('reserved_at').nullable()`)
    expect(JOBS_TABLE_MIGRATION).toContain(`t.string('uuid').unique()`)
    expect(JOBS_TABLE_MIGRATION).toContain(`t.timestamp('failed_at').useCurrent()`)
  })

  test('down() drops all three tables', async () => {
    expect(await run('down')).toEqual(['drop jobs', 'drop job_batches', 'drop failed_jobs'])
  })
})
