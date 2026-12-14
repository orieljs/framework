import { mkdtemp, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileStore } from '@orieljs/cache'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

/** Run once, right after a waiter's first look at the lock; and one inode for every file, as Linux reuses a freed one. */
const look = vi.hoisted(() => ({ path: '', then: undefined as (() => Promise<void>) | undefined }))

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  const looked = async (path: unknown) => {
    const then = path === look.path ? look.then : undefined
    if (then) look.then = undefined
    await then?.()
  }
  const sameInode = <T extends { ino: number | bigint }>(stats: T): T => Object.assign(stats, { ino: 1 })
  return {
    ...fs,
    stat: async (path: string) => {
      const stats = sameInode(await fs.stat(path))
      await looked(path)
      return stats
    },
    open: async (path: string, flags?: string) => {
      const file = await fs.open(path, flags)
      const stat = file.stat.bind(file)
      file.stat = (async () => sameInode(await stat())) as typeof file.stat
      await looked(path)
      return file
    },
  }
})

let dir: string
let mutex: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oriel-takeover-'))
  mutex = join(dir, 'entry.lock')
  look.path = mutex
})

afterEach(() => rm(dir, { recursive: true, force: true }))

const take = () => (new FileStore(dir) as unknown as { acquireMutex(mutex: string): Promise<string | undefined> }).acquireMutex(mutex)

async function leaveStaleLock(): Promise<void> {
  await writeFile(mutex, 'crashed')
  const longAgo = new Date(Date.now() - 60_000)
  await utimes(mutex, longAgo, longAgo)
}

test('a stale lock replaced while a waiter looks at it is not taken from its new holder', async () => {
  await leaveStaleLock()
  look.then = async () => {
    await writeFile(`${mutex}.next`, 'the-new-holder')
    await rename(`${mutex}.next`, mutex)
  }

  expect(await take()).toBeUndefined()
  expect(look.then).toBeUndefined()
})

test('a stale lock nobody else wants is taken', async () => {
  await leaveStaleLock()

  expect(await take()).toBeDefined()
})
