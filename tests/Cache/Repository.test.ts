import { InvalidCacheConfigError, MemoryStore, Repository } from '@orieljs/cache'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

let repo: Repository

beforeEach(() => {
  repo = new Repository(new MemoryStore())
})

describe('get/put/has/missing', () => {
  test('missing keys return undefined, or the default (value or factory)', async () => {
    expect(await repo.get('x')).toBeUndefined()
    expect(await repo.get('x', 'd')).toBe('d')
    expect(await repo.get('x', () => 'computed')).toBe('computed')
  })

  test('put then get round-trips the value', async () => {
    await repo.put('user', { name: 'Ann' }, 60)
    expect(await repo.get('user')).toEqual({ name: 'Ann' })
    expect(await repo.has('user')).toBe(true)
    expect(await repo.missing('user')).toBe(false)
  })

  test('ttl undefined means forever, 0 or negative means forget (Review Focus #3)', async () => {
    await repo.put('a', 1)
    expect(await repo.get('a')).toBe(1)

    await repo.put('b', 1, 60)
    await repo.put('b', 2, 0)
    expect(await repo.get('b')).toBeUndefined()

    await repo.put('c', 1, 60)
    await repo.put('c', 2, -5)
    expect(await repo.get('c')).toBeUndefined()
  })

  test('a short ttl expires', async () => {
    await repo.put('short', 'v', 0.05)
    expect(await repo.get('short')).toBe('v')
    await new Promise((r) => setTimeout(r, 80))
    expect(await repo.get('short')).toBeUndefined()
  })
})

describe('add', () => {
  test('only stores when missing', async () => {
    expect(await repo.add('once', 'a', 60)).toBe(true)
    expect(await repo.add('once', 'b', 60)).toBe(false)
    expect(await repo.get('once')).toBe('a')
  })

  test('ttl 0 or negative never adds anything', async () => {
    expect(await repo.add('x', 1, 0)).toBe(false)
    expect(await repo.has('x')).toBe(false)
  })

  test('succeeds again once the previous entry has expired', async () => {
    await repo.add('renew', 'a', 0.05)
    await new Promise((r) => setTimeout(r, 80))
    expect(await repo.add('renew', 'b', 60)).toBe(true)
    expect(await repo.get('renew')).toBe('b')
  })
})

describe('increment/decrement', () => {
  test('increment on a missing key starts at 0 (Laravel behaviour)', async () => {
    expect(await repo.increment('hits')).toBe(1)
    expect(await repo.increment('hits', 4)).toBe(5)
    expect(await repo.decrement('hits', 2)).toBe(3)
  })

  test('increment preserves an existing ttl', async () => {
    await repo.put('views', 1, 60)
    await repo.increment('views')
    expect(await repo.get('views')).toBe(2)
  })
})

describe('forever/pull/forget/flush', () => {
  test('forever never expires; forget removes it and a second forget returns false', async () => {
    await repo.forever('perm', 'v')
    expect(await repo.get('perm')).toBe('v')
    expect(await repo.forget('perm')).toBe(true)
    expect(await repo.get('perm')).toBeUndefined()
    expect(await repo.forget('perm')).toBe(false)
  })

  test('pull returns and removes, and applies the default on a miss', async () => {
    await repo.put('once', 'v', 60)
    expect(await repo.pull('once')).toBe('v')
    expect(await repo.get('once')).toBeUndefined()
    expect(await repo.pull('missing', 'd')).toBe('d')
  })

  test('flush clears everything', async () => {
    await repo.put('a', 1, 60)
    await repo.put('b', 2, 60)
    expect(await repo.flush()).toBe(true)
    expect(await repo.get('a')).toBeUndefined()
    expect(await repo.get('b')).toBeUndefined()
  })
})

describe('many', () => {
  test('returns undefined for keys that are missing or expired', async () => {
    await repo.put('a', 1, 60)
    await repo.put('b', 2, 60)
    expect(await repo.many(['a', 'b', 'c'])).toEqual({ a: 1, b: 2, c: undefined })
  })
})

describe('remember/rememberForever', () => {
  test('caches the callback result and does not call it again on a hit', async () => {
    let calls = 0
    const compute = () => { calls++; return 'computed' }
    expect(await repo.remember('memo', 60, compute)).toBe('computed')
    expect(await repo.remember('memo', 60, compute)).toBe('computed')
    expect(calls).toBe(1)
  })

  test('does not cache an undefined result (Review Focus #1)', async () => {
    let calls = 0
    const compute = () => { calls++; return undefined }
    expect(await repo.remember('nothing', 60, compute)).toBeUndefined()
    expect(await repo.remember('nothing', 60, compute)).toBeUndefined()
    expect(calls).toBe(2)
    expect(await repo.has('nothing')).toBe(false)
  })

  test('rememberForever never expires', async () => {
    await repo.rememberForever('x', () => 'v')
    expect(await repo.get('x')).toBe('v')
  })
})

describe('tags', () => {
  test('a store with no tag support throws a clear error', () => {
    expect(() => repo.tags('users')).toThrow(/does not support tags/)
    expect(() => repo.tags(['users', 'posts'])).toThrow(/redis/)
  })
})

describe('lock', () => {
  test('lock(key, 0) means no expiry, same as lock(key) with no seconds at all (Laravel: 0 = no expiry)', async () => {
    // Callers such as Bus's UniqueLock compute `uniqueFor ?? 0`, so a 0-second lock must behave like an
    // undefined-seconds lock (held until released), not expire immediately.
    const a = repo.lock('once', 0)
    const b = repo.lock('once', 0)
    expect(await a.get()).toBe(true)
    expect(await b.get()).toBe(false)
    expect(await a.release()).toBe(true)
  })
})

describe('MemoryStore (backs both the memory and array drivers)', () => {
  test('a bounded store evicts the least recently used entry', async () => {
    const bounded = new Repository(new MemoryStore('', 2))
    await bounded.put('a', 1, 60)
    await bounded.put('b', 2, 60)
    await bounded.get('a') // touch a, so b becomes least-recently-used
    await bounded.put('c', 3, 60) // evicts b
    expect(await bounded.get('a')).toBe(1)
    expect(await bounded.get('b')).toBeUndefined()
    expect(await bounded.get('c')).toBe(3)
  })

  test('maxItems must be at least 1', () => {
    for (const bad of [0, -1, 0.5, Number.NaN]) {
      expect(() => new MemoryStore('', bad)).toThrow(InvalidCacheConfigError)
    }
    expect(() => new MemoryStore('', 1)).not.toThrow()
  })

  test('an unbounded store (the default, used for the array driver) never evicts', async () => {
    const unbounded = new Repository(new MemoryStore())
    for (let i = 0; i < 50; i++) await unbounded.put(`k${i}`, i, 60)
    expect(await unbounded.get('k0')).toBe(0)
    expect(await unbounded.get('k49')).toBe(49)
  })

  test('the prefix isolates keys, e.g. two stores sharing one process', async () => {
    const a = new Repository(new MemoryStore('a_'))
    const b = new Repository(new MemoryStore('b_'))
    await a.put('x', 1, 60)
    expect(await b.get('x')).toBeUndefined()
  })

  test('values round-trip through JSON even here, so behaviour matches every other driver', async () => {
    await repo.put('when', new Date('2026-01-01T00:00:00.000Z'), 60)
    expect(await repo.get('when')).toBe('2026-01-01T00:00:00.000Z')
  })
})

describe('touch', () => {
  afterEach(() => void vi.useRealTimers())

  test('touch() sets the expiry of a present key and keeps its value', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await repo.put('k', 'v', 10)
    expect(await repo.touch('k', 60)).toBe(true)
    vi.advanceTimersByTime(30_000)
    expect(await repo.get('k')).toBe('v')
    expect(await repo.touch('k', 5)).toBe(true)
    vi.advanceTimersByTime(6_000)
    expect(await repo.get('k')).toBeUndefined()
  })

  test('touch() on a missing or expired key is false and creates nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    expect(await repo.touch('missing', 60)).toBe(false)
    expect(await repo.get('missing')).toBeUndefined()
    await repo.put('gone', 'v', 1)
    vi.advanceTimersByTime(2_000)
    expect(await repo.touch('gone', 60)).toBe(false)
    expect(await repo.get('gone')).toBeUndefined()
  })
})
