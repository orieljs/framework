import { mkdir, mkdtemp, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { FileStore } from '@orieljs/cache'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// What happens to a lock its crashed holder left, when others act between two file operations of a waiter's takeover.

type Operation = { name: string; args: unknown[] }

/** Run before and after each file operation of the store, which waits for it; not for the operations it makes itself. */
const during = vi.hoisted(() => ({
  before: undefined as ((operation: { name: string; args: unknown[] }) => unknown) | undefined,
  after: undefined as ((operation: { name: string; args: unknown[] }) => unknown) | undefined,
}))

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  let inside = false
  const run = async (hook: ((operation: Operation) => unknown) | undefined, operation: Operation) => {
    if (hook === undefined || inside) return
    inside = true
    try {
      await hook(operation)
    } finally {
      inside = false
    }
  }
  const watched = (name: string, method: (...args: never[]) => Promise<unknown>) => async (...args: never[]) => {
    await run(during.before, { name, args })
    const result = await method(...args)
    await run(during.after, { name, args })
    return result
  }
  const names = ['link', 'open', 'readFile', 'rename', 'rm', 'stat', 'writeFile'] as const
  return { ...fs, ...Object.fromEntries(names.map((name) => [name, watched(name, fs[name] as never)])) }
})

interface Locks {
  path(key: string): string
  acquireMutex(mutex: string): Promise<string | undefined>
  releaseMutex(mutex: string, token: string): Promise<void>
}

const LIVE = 'the-new-holder'

let dir: string
let store: FileStore
let locks: Locks
let mutex: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oriel-takeover-'))
  store = new FileStore(dir)
  locks = store as unknown as Locks
  mutex = `${locks.path('key')}.lock`
  await mkdir(dirname(mutex), { recursive: true })
})

afterEach(async () => {
  during.before = during.after = undefined
  await rm(dir, { recursive: true, force: true })
})

async function leaveStale(path: string): Promise<void> {
  await writeFile(path, 'crashed')
  const longAgo = new Date(Date.now() - 60_000)
  await utimes(path, longAgo, longAgo)
}

/** Another waiter's finished takeover: a fresh lock in the stale one's place. */
async function replaceWithLive(): Promise<void> {
  await writeFile(`${mutex}.next`, LIVE)
  await rename(`${mutex}.next`, mutex)
}

const files = async () => (await readdir(dirname(mutex))).sort()
const contents = () => readFile(mutex, 'utf8').catch(() => undefined)
const isLook = ({ name, args }: Operation) => name === 'open' && args[0] === mutex

test('a stale lock nobody else wants is taken', async () => {
  await leaveStale(mutex)

  const token = await locks.acquireMutex(mutex)
  expect(token).toBeDefined()
  expect(await contents()).toBe(token)
  expect(await files()).toEqual([basename(mutex)])
})

test('a stale lock replaced while a waiter looks at it is not taken from its new holder', async () => {
  await leaveStale(mutex)
  let replaced = false
  during.after = async (operation) => {
    if (replaced || !isLook(operation)) return
    replaced = true
    await replaceWithLive()
  }

  expect(await locks.acquireMutex(mutex)).toBeUndefined()
  expect(replaced).toBe(true)
  expect(await contents()).toBe(LIVE)
})

test('a third waiter never gets the lock while two others settle a stale one', async () => {
  await leaveStale(mutex)
  const third: Array<string | undefined> = []
  let replaced = false
  const tryThird = async () => {
    if (replaced) third.push(await locks.acquireMutex(mutex))
  }
  during.before = tryThird
  during.after = async (operation) => {
    if (!replaced && isLook(operation)) {
      replaced = true
      await replaceWithLive()
    }
    await tryThird()
  }

  expect(await locks.acquireMutex(mutex)).toBeUndefined()
  expect(third.length).toBeGreaterThan(2)
  expect(third.filter((token) => token !== undefined)).toEqual([])
  expect(await contents()).toBe(LIVE)
})

test('a lock released during a takeover stays released', async () => {
  for (let step = 0; ; step++) {
    await leaveStale(mutex)
    let replaced = false
    let left = step
    let released = false
    during.after = async (operation) => {
      if (!replaced && isLook(operation)) {
        replaced = true
        await replaceWithLive()
      }
      if (!replaced || released || left-- > 0) return
      released = true
      await locks.releaseMutex(mutex, LIVE)
    }

    const token = await locks.acquireMutex(mutex)
    during.after = undefined
    if (!released) {
      expect(step).toBeGreaterThan(2)
      return
    }
    expect(await contents(), `released after operation ${step}`).toBe(token)
    await rm(mutex, { force: true })
  }
})

test('a takeover cut short by a crash is taken over in turn', async () => {
  await leaveStale(mutex)
  await leaveStale(`${mutex}.takeover`)

  const token = await locks.acquireMutex(mutex)
  expect(token).toBeDefined()
  expect(await contents()).toBe(token)
  expect(await files()).toHaveLength(1)
})

// Windows, while another process has the file open.
test.each(['EPERM', 'EACCES', 'EBUSY'])('a takeover whose rename is refused with %s takes nothing', async (code) => {
  await leaveStale(mutex)
  during.before = ({ name, args }) => {
    if (name === 'rename' && args.includes(mutex)) throw Object.assign(new Error('refused'), { code })
  }

  expect(await locks.acquireMutex(mutex)).toBeUndefined()
  expect(await files()).toHaveLength(1)

  during.before = undefined
  expect(await locks.acquireMutex(mutex)).toBeDefined()
})

test('add() on an expired key takes a stale lock over, and only one of two at once wins', async () => {
  await store.put('key', 'old', -1)
  await leaveStale(mutex)
  expect(await store.add('key', 'alone', 60)).toBe(true)

  for (let round = 0; round < 20; round++) {
    await store.put('key', 'old', -1)
    await leaveStale(mutex)
    const added = await Promise.all([store.add('key', 'a', 60), new FileStore(dir).add('key', 'b', 60)])
    expect(added.filter(Boolean), `round ${round}`).toHaveLength(1)
    expect(await store.get('key')).toBe(added[0] ? 'a' : 'b')
  }
})

/**
 * Takes a stale lock again and again, `event` happening once each time: before, then after, its first file operation, then
 * its second, and so on. `work` gets that point's name once it has happened. Returns how many points there were.
 */
async function atEachPoint(event: () => Promise<void>, work: (point: () => string) => Promise<void>): Promise<number> {
  for (let nth = 0; ; nth++) {
    let left = nth
    let point = ''
    const at = (when: string) => async ({ name }: Operation) => {
      if (point || left-- > 0) return
      point = `${when} ${name}`
      await event()
    }
    await store.put('key', 'old', -1)
    await leaveStale(mutex)
    during.before = at('before')
    during.after = at('after')
    await work(() => `${nth}: ${point}`)
    during.before = during.after = undefined
    if (!point) return nth
    await rm(mutex, { force: true })
  }
}

// Not every holder of an old lock has crashed: one whose process was asleep wakes up, finishes and lets go.
test("a stalled holder that lets go leaves a takeover only its last look and its rename to overwrite the next holder's lock in", async () => {
  const twoHolders: string[] = []
  let next: string | undefined
  const points = await atEachPoint(
    async () => {
      await locks.releaseMutex(mutex, 'crashed')
      next = await locks.acquireMutex(mutex)
    },
    async (point) => {
      next = undefined
      const taken = await locks.acquireMutex(mutex)
      if (taken !== undefined && next !== undefined) twoHolders.push(point().replace(/^\d+: /, ''))
    },
  )

  expect(points).toBeGreaterThan(10)
  // One moment, seen from its two ends: no file operation of the takeover's own comes between them.
  expect(twoHolders).toEqual(['after open', 'before rename'])
})

test('add() on an expired key wins when the stalled holder lets go at any moment', async () => {
  const points = await atEachPoint(
    () => locks.releaseMutex(mutex, 'crashed'),
    async (point) => {
      const added = await store.add('key', 'new', 60)
      expect(added, point()).toBe(true)
    },
  )
  expect(points).toBeGreaterThan(10)
})
