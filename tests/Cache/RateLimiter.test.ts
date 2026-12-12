import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CacheManager as CacheManagerToken, ConfigRepository, RateLimiter as RateLimiterToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository as ConfigRepositoryImpl } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { CacheRateLimiter, CacheServiceProvider, DatabaseStore, FileStore, MemoryStore, RateLimiter, Repository } from '@orieljs/cache'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

afterEach(() => {
  vi.useRealTimers()
  Container.setInstance(undefined)
})

/** A limiter over one store (the factory is called on every operation, so it must return the same store). */
const over = (store: Repository) => new CacheRateLimiter(() => store)
const memoryLimiter = () => over(new Repository(new MemoryStore()))

describe.each([
  ['memory', memoryLimiter],
  ['database', () => over(new Repository(new DatabaseStore(new FakeDatabaseManager().connection(), 'cache')))],
])('CacheRateLimiter over the %s store', (_name, make) => {
  test('hit() counts attempts in a window; tooManyAttempts() is true at the limit', async () => {
    const limiter = make()
    expect(await limiter.attempts('login|1.2.3.4')).toBe(0)
    expect(await limiter.hit('login|1.2.3.4')).toBe(1)
    expect(await limiter.hit('login|1.2.3.4')).toBe(2)
    expect(await limiter.attempts('login|1.2.3.4')).toBe(2)
    expect(await limiter.remaining('login|1.2.3.4', 5)).toBe(3)
    expect(await limiter.tooManyAttempts('login|1.2.3.4', 3)).toBe(false)
    await limiter.hit('login|1.2.3.4')
    expect(await limiter.tooManyAttempts('login|1.2.3.4', 3)).toBe(true)
    expect(await limiter.remaining('login|1.2.3.4', 3)).toBe(0)
    expect(await limiter.attempts('other')).toBe(0)
  })

  test('availableIn() counts down from the decay of the first hit; clear() resets the key', async () => {
    const limiter = make()
    await limiter.hit('k', 120)
    await limiter.hit('k', 30) // the window started at the first hit: its decay wins
    expect(await limiter.availableIn('k')).toBeGreaterThanOrEqual(119)
    expect(await limiter.availableIn('k')).toBeLessThanOrEqual(120)
    await limiter.clear('k')
    expect([await limiter.attempts('k'), await limiter.availableIn('k')]).toEqual([0, 0])
  })
})

test('the window ends after the decay: attempts start again from zero', async () => {
  vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') })
  const limiter = memoryLimiter()
  for (let i = 0; i < 5; i++) await limiter.hit('k', 60)
  expect(await limiter.tooManyAttempts('k', 5)).toBe(true)
  vi.advanceTimersByTime(59_000)
  expect(await limiter.tooManyAttempts('k', 5)).toBe(true)
  expect(await limiter.availableIn('k')).toBe(1)
  vi.advanceTimersByTime(2_000)
  expect(await limiter.tooManyAttempts('k', 5)).toBe(false)
  expect(await limiter.hit('k', 60)).toBe(1)
})

test('keys are cleaned like Laravel: accented letters count as their plain letter', async () => {
  const limiter = memoryLimiter()
  await limiter.hit('zoë@example.com|1.2.3.4')
  await limiter.hit('zoe@example.com|1.2.3.4')
  expect(await limiter.attempts('zoé@example.com|1.2.3.4')).toBe(2)
})

describe('CacheServiceProvider and the RateLimiter facade', () => {
  async function boot(cache: Record<string, unknown>) {
    const app = new Application('/tmp/oriel-cache-limiter')
    app.instance(ConfigRepository, new ConfigRepositoryImpl({ cache }))
    await app.register(CacheServiceProvider)
    await app.boot()
    Container.setInstance(app)
    return app
  }

  test('binds one limiter over the default store, reachable through the facade', async () => {
    const app = await boot({ default: 'array' })
    const limiter = app.make(RateLimiterToken)
    expect(limiter).toBeInstanceOf(CacheRateLimiter)
    expect(app.make(RateLimiterToken)).toBe(limiter)
    await RateLimiter.hit('facade')
    expect(await limiter.attempts('facade')).toBe(1)
  })

  test('cache.limiter names another store', async () => {
    const app = await boot({ default: 'array', limiter: 'memory' })
    await RateLimiter.hit('k')
    expect(await app.make(CacheManagerToken).store('memory').get('k')).toBe(1)
    expect(await app.make(CacheManagerToken).store('array').get('k')).toBeUndefined()
  })
})

test('attempt() runs the callback while the count allows it', async () => {
  const limiter = memoryLimiter()
  let calls = 0
  const send = () => limiter.attempt('send-message:7', 2, () => {
    calls++
    return calls === 1 ? undefined : 'sent'
  })
  expect(await send()).toBe(true)
  expect(await send()).toBe('sent')
  expect(await send()).toBe(false)
  expect(calls).toBe(2)
  expect(await limiter.attempt('async', 1, async () => 'later', 30)).toBe('later')
  expect(await limiter.availableIn('async')).toBeGreaterThan(25)
})

describe('counting first', () => {
  let dir: string
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'oriel-limiter-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  describe.each([
    ['memory', () => memoryLimiter()],
    ['file', () => over(new Repository(new FileStore(dir)))],
  ])('attempt() over the %s store', (_name, make) => {
    test('20 attempts at once run the callback 5 times, every round', async () => {
      const limiter = make()
      for (let round = 0; round < 10; round++) {
        let calls = 0
        const results = await Promise.all(Array.from({ length: 20 }, () => limiter.attempt('burst', 5, () => void calls++)))
        expect([calls, results.filter((result) => result === true).length, await limiter.attempts('burst')]).toEqual([5, 5, 5])
        await limiter.clear('burst')
      }
    })
  })

  test('a refused attempt, and one whose callback throws, are taken back', async () => {
    const limiter = memoryLimiter()
    expect(await limiter.attempt('k', 2, () => 'one')).toBe('one')
    await expect(
      limiter.attempt('k', 2, () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await limiter.attempts('k')).toBe(1)
    expect(await limiter.attempt('k', 2, () => 'two')).toBe('two')
    expect(await limiter.attempt('k', 2, () => 'three')).toBe(false)
    expect(await limiter.attempts('k')).toBe(2)
  })

  test('attempts taken back after their window ended leave nothing behind, so the next window has its own limit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = new MemoryStore()
    const limiter = over(new Repository(store))
    let ended = false
    const slow = async () => {
      if (!ended) vi.advanceTimersByTime(61_000)
      ended = true
      throw new Error('late')
    }
    await Promise.allSettled([limiter.attempt('api', 3, slow), limiter.attempt('api', 3, slow), limiter.attempt('api', 3, slow)])
    expect(await store.get('api')).toBeUndefined()
    let calls = 0
    for (let i = 0; i < 10; i++) await limiter.attempt('api', 3, () => void calls++)
    expect(calls).toBe(3)
  })

  test('a count taken below 0 inside its window ends with the window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = new MemoryStore()
    const limiter = over(new Repository(store))
    await limiter.hit('k', 60)
    expect(await limiter.decrement('k', 60, 3)).toBe(-2)
    await limiter.hit('vanished', 60)
    await store.forget('vanished')
    expect(await limiter.decrement('vanished')).toBe(-1)
    vi.advanceTimersByTime(61_000)
    expect([await limiter.attempts('k'), await limiter.attempts('vanished')]).toEqual([0, 0])
  })

  test("a count that vanishes (expired, or cleared) between hit()'s add() and its increment() gets the window again", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      let vanish = false
      class Vanishing extends MemoryStore {
        override async increment(key: string, by: number): Promise<number> {
          if (vanish && !key.endsWith(':timer')) {
            vanish = false
            await this.forget(key)
          }
          return super.increment(key, by)
        }
      }
      const limiter = over(new Repository(new Vanishing()))
      await limiter.hit('login', 60)
      vanish = true
      expect(await limiter.hit('login', 60)).toBe(1)
      vi.advanceTimersByTime(61_000)
      expect(await limiter.attempts('login')).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  test("a vanished count's window ends when the timer's does, not a fresh decay later", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      let vanish = false
      class Vanishing extends MemoryStore {
        override async increment(key: string, by: number): Promise<number> {
          if (vanish && !key.endsWith(':timer')) {
            vanish = false
            await this.forget(key)
          }
          return super.increment(key, by)
        }
      }
      const limiter = over(new Repository(new Vanishing()))
      await limiter.hit('login', 60)
      vi.advanceTimersByTime(40_000)
      vanish = true
      expect(await limiter.hit('login', 60)).toBe(1)
      vi.advanceTimersByTime(21_000)
      expect(await limiter.attempts('login')).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  test('hits made while an attempt is taken back to 0 are all counted', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let gated = false
    class SlowRepair extends MemoryStore {
      override async put(key: string, value: unknown, seconds: number): Promise<boolean> {
        if (gated && !key.endsWith(':timer')) await gate
        return super.put(key, value, seconds)
      }
    }
    const limiter = over(new Repository(new SlowRepair()))
    await expect(limiter.attempt('k', 1, () => {
      throw new Error('taken back')
    })).rejects.toThrow('taken back')
    expect(await limiter.attempts('k')).toBe(0)
    gated = true
    const hits = Promise.all([limiter.hit('k'), limiter.hit('k'), limiter.hit('k')])
    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    await hits
    expect(await limiter.attempts('k')).toBe(3)
  })

  test("hit()'s first count can't be put back to 1 by a hit that lost the race", async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let first = true
    class SlowFirstIncrement extends MemoryStore {
      override async increment(key: string, by: number): Promise<number> {
        if (first) {
          first = false
          await gate
        }
        return super.increment(key, by)
      }
    }
    const limiter = over(new Repository(new SlowFirstIncrement()))
    let done = 0
    await Promise.all(Array.from({ length: 20 }, () => limiter.hit('burst').then(() => void (++done === 19 && release()))))
    expect(await limiter.attempts('burst')).toBe(20)
  })
})
