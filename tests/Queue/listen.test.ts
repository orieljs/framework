import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClassRegistry as ClassRegistryToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { DatabaseManagerImpl } from '@orieljs/database'
import { DatabaseQueue } from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { runEntry } from '../Console/support/runtime'
import { RecordPid } from './fixtures/listen/app/Jobs/RecordPid'

const entry = join(import.meta.dirname, 'fixtures', 'listen', 'oriel.ts')
let dir: string
let env: Record<string, string>

/** Creates the jobs table in the run's SQLite file and pushes one RecordPid job per label. */
async function pushJobs(...labels: string[]): Promise<void> {
  const db = new DatabaseManagerImpl({ default: 'sqlite', connections: { sqlite: { driver: 'sqlite', database: env.LISTEN_DATABASE! } } })
  const container = new Container()
  container.instance(ClassRegistryToken, new ClassRegistry())
  try {
    await db.getSchemaBuilder().create('jobs', (t) => {
      t.id()
      t.string('queue').index()
      t.longText('payload')
      t.unsignedTinyInteger('attempts')
      t.unsignedInteger('reserved_at').nullable()
      t.unsignedInteger('available_at')
      t.unsignedInteger('created_at')
    })
    const queue = new DatabaseQueue(container, () => db.connection(), { table: 'jobs', queue: 'default', retryAfter: 90 })
    for (const label of labels) await queue.push(new RecordPid(label))
  } finally {
    await db.disconnectAll()
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-queue-listen-'))
  env = { LISTEN_DATABASE: join(dir, 'database.sqlite'), LISTEN_PIDS: join(dir, 'pids.txt') }
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

// Real processes on the runtime running the suite: the listener, and one `queue:work --once` per job.
describe('queue:listen', { timeout: 90_000 }, () => {
  test('runs each job in a fresh process, and --stop-when-empty ends it', async () => {
    await pushJobs('first', 'second')
    const result = await runEntry(entry, ['queue:listen', '--stop-when-empty', '--sleep=0'], env)
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)

    const ran = readFileSync(env.LISTEN_PIDS!, 'utf8').trim().split('\n').map((line) => line.split(' '))
    expect(ran.map(([label]) => label)).toEqual(['first', 'second'])
    const pids = ran.map(([, pid]) => Number(pid))
    expect(new Set(pids).size).toBe(2)
    expect(pids).not.toContain(result.pid)

    expect(result.stdout.match(/Processing jobs from the \[default\] queue\./g)).toHaveLength(1)
    expect(result.stdout.match(/RecordPid \d+ms DONE/g)).toHaveLength(2)
  })
})
