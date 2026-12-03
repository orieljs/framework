import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { FileStore } from '@orieljs/cache'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { runEntry } from '../Console/support/runtime'

let dir: string
let store: FileStore

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oriel-cache-'))
  store = new FileStore(dir)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** Mirrors FileStore's hashed layout, so tests can plant corrupt files and stale lock files. */
const pathFor = (key: string): string => {
  const hash = createHash('sha1').update(key).digest('hex')
  return join(dir, hash.slice(0, 2), hash.slice(2, 4), hash)
}

const filesUnder = async (root: string): Promise<string[]> =>
  (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name)

describe('get/put', () => {
  test('put then get round-trips, hashed into subdirectories under the given directory', async () => {
    await store.put('user:1', { name: 'Ann' }, 60)
    expect(await store.get('user:1')).toEqual({ name: 'Ann' })
  })

  test('missing keys return undefined', async () => {
    expect(await store.get('nope')).toBeUndefined()
  })

  test('expired entries read as undefined, and reads never delete files', async () => {
    await store.put('short', 'v', 0.05)
    await new Promise((r) => setTimeout(r, 80))
    expect(await store.get('short')).toBeUndefined()
    expect(await store.many(['short'])).toEqual({})
    expect(await filesUnder(dir)).toHaveLength(1)
  })

  test('a corrupt file is a cache miss, not an error', async () => {
    await mkdir(dirname(pathFor('bad')), { recursive: true })
    await writeFile(pathFor('bad'), 'not a cache payload')
    expect(await store.get('bad')).toBeUndefined()
    expect(await store.many(['bad'])).toEqual({})
    expect(await store.add('bad', 'good', 60)).toBe(true)
    expect(await store.get('bad')).toBe('good')
  })

  test('writes are atomic (temp file + rename): a large value never reads back truncated', async () => {
    await store.put('big', 'x'.repeat(50_000), 60)
    expect((await store.get('big') as string).length).toBe(50_000)
  })
})

describe('add (Review Focus #2: exclusive create is the atomicity primitive)', () => {
  test('only the first add() for a key succeeds', async () => {
    expect(await store.add('once', 'a', 60)).toBe(true)
    expect(await store.add('once', 'b', 60)).toBe(false)
    expect(await store.get('once')).toBe('a')
  })

  test('exactly one of several concurrent add() calls for the same key wins', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => store.add('race', i, 60)))
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  test('add() succeeds again once the previous entry has expired', async () => {
    await store.add('renew', 'a', 0.05)
    await new Promise((r) => setTimeout(r, 80))
    expect(await store.add('renew', 'b', 60)).toBe(true)
    expect(await store.get('renew')).toBe('b')
  })

  test('exactly one of five concurrent add() calls wins on a key holding an EXPIRED entry', async () => {
    for (let round = 0; round < 20; round++) {
      const key = `expired-race-${round}`
      await store.put(key, 'old', -1)
      const results = await Promise.all(Array.from({ length: 5 }, (_, i) => store.add(key, i, 60)))
      expect(results.filter(Boolean)).toHaveLength(1)
      expect(await store.get(key)).toBe(results.indexOf(true))
    }
  })

  test('a get() of an expired key never erases a concurrent add()', async () => {
    for (let round = 0; round < 20; round++) {
      const key = `get-vs-add-${round}`
      await store.put(key, 'old', -1)
      const [added] = await Promise.all([store.add(key, 'new', 60), store.get(key), store.get(key), store.many([key])])
      expect(added).toBe(true)
      expect(await store.get(key)).toBe('new')
    }
  })

  test('taking over an expired entry backs off while another add() holds the key mutex', async () => {
    await store.put('held', 'old', -1)
    await writeFile(`${pathFor('held')}.lock`, 'someone-else')
    expect(await store.add('held', 'new', 60)).toBe(false)
  })

  test('a stale key mutex left by a crashed process does not wedge the key', async () => {
    await store.put('wedged', 'old', -1)
    const lock = `${pathFor('wedged')}.lock`
    await writeFile(lock, 'crashed')
    const longAgo = new Date(Date.now() - 60_000)
    await utimes(lock, longAgo, longAgo)
    expect(await store.add('wedged', 'new', 60)).toBe(true)
    expect(await store.get('wedged')).toBe('new')
  })

  test('add() leaves no temp or lock files behind', async () => {
    await store.put('tidy', 'old', -1)
    await Promise.all(Array.from({ length: 5 }, (_, i) => store.add('tidy', i, 60)))
    expect(await filesUnder(dir)).toHaveLength(1)
  })

  test('add() with no ttl stores forever', async () => {
    expect(await store.add('perm', 'v')).toBe(true)
    expect(await store.get('perm')).toBe('v')
  })
})

describe('increment/decrement', () => {
  test('increment on a missing key starts at 0', async () => {
    expect(await store.increment('hits', 1)).toBe(1)
    expect(await store.increment('hits', 4)).toBe(5)
    expect(await store.decrement('hits', 2)).toBe(3)
  })
})

describe('increment/decrement at once', () => {
  test('50 increments at once all count', async () => {
    await Promise.all(Array.from({ length: 50 }, () => store.increment('hits', 1)))
    expect(await store.get('hits')).toBe(50)
  })

  test('two stores on one directory share the count', async () => {
    const other = new FileStore(dir)
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? store : other).increment('shared', 1)))
    expect(await store.get('shared')).toBe(20)
  })

  test('decrements at once all count', async () => {
    await store.put('left', 30, 60)
    await Promise.all(Array.from({ length: 10 }, () => store.decrement('left', 1)))
    expect(await store.get('left')).toBe(20)
  })

  test('increment() waits while another process holds the key mutex', async () => {
    await store.put('held', 1, 60)
    const lock = `${pathFor('held')}.lock`
    await writeFile(lock, 'another-process')
    const started = Date.now()
    setTimeout(() => void rm(lock, { force: true }), 150)
    expect(await store.increment('held', 1)).toBe(2)
    expect(Date.now() - started).toBeGreaterThanOrEqual(140)
  })

  test("a crashed process's mutex doesn't wedge increment()", async () => {
    const lock = `${pathFor('wedged')}.lock`
    await mkdir(dirname(lock), { recursive: true })
    await writeFile(lock, 'crashed')
    const longAgo = new Date(Date.now() - 60_000)
    await utimes(lock, longAgo, longAgo)
    expect(await store.increment('wedged', 1)).toBe(1)
    expect(await filesUnder(dir)).toHaveLength(1)
  })

  test('four processes counting one key at once end at the total', async () => {
    const entry = join(import.meta.dirname, 'fixtures', 'increment.ts')
    const runs = await Promise.all(Array.from({ length: 4 }, () => runEntry(entry, [dir, 'across', '50'])))
    expect(runs.map((run) => run.status)).toEqual([0, 0, 0, 0])
    expect(await store.get('across')).toBe(200)
  }, 60_000)
})

describe('forget/flush', () => {
  test('forget removes the file; a second forget returns false', async () => {
    await store.put('x', 1, 60)
    expect(await store.forget('x')).toBe(true)
    expect(await store.forget('x')).toBe(false)
  })

  test('flush clears the whole directory', async () => {
    await store.put('a', 1, 60)
    await store.put('b', 2, 60)
    expect(await store.flush()).toBe(true)
    expect(await store.get('a')).toBeUndefined()
    expect(await store.get('b')).toBeUndefined()
  })
})

describe('many', () => {
  test('returns only present, unexpired keys', async () => {
    await store.put('a', 1, 60)
    expect(await store.many(['a', 'b'])).toEqual({ a: 1 })
  })
})
