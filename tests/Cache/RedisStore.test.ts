import { LockTimeoutError, makeRedisClient, RedisLock, RedisRepository, RedisStore } from '@orieljs/cache'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

// Never import `ioredis` directly in tests (R10): pnpm doesn't hoist it for `tests/**` the way it does for
// `src/Oriel/Cache/**`, so a direct `import Redis from 'ioredis'` here fails `pnpm typecheck` even inside a
// describe.skipIf block (the skip only applies at runtime). Go through Cache's own exported `makeRedisClient`
// instead, exactly like real callers (CacheServiceProvider) do.
describe('makeRedisClient (no server needed: lazyConnect)', () => {
  test('a url keeps the other connection options, such as db', async () => {
    const client = await makeRedisClient({ url: 'redis://127.0.0.1:6399', db: 3, lazyConnect: true, driver: 'redis', prefix: 'p:' })
    try {
      expect(client.options.db).toBe(3)
      expect(client.options.port).toBe(6399)
      expect(client.options.lazyConnect).toBe(true)
    } finally {
      client.disconnect()
    }
  })

  test('a string client (a driver name such as "ioredis") is not treated as a client instance', async () => {
    const client = await makeRedisClient({ client: 'ioredis', host: '127.0.0.1', port: 6398, lazyConnect: true })
    try {
      expect(typeof client.get).toBe('function')
      expect(client.options.port).toBe(6398)
    } finally {
      client.disconnect()
    }
  })

  test('a prebuilt client instance is returned as is', async () => {
    const prebuilt = await makeRedisClient({ port: 6397, lazyConnect: true })
    try {
      expect(await makeRedisClient({ client: prebuilt })).toBe(prebuilt)
    } finally {
      prebuilt.disconnect()
    }
  })
})

describe.skipIf(!process.env.REDIS_URL)('RedisStore + RedisLock + tags (needs REDIS_URL)', () => {
  let redis: Awaited<ReturnType<typeof makeRedisClient>>

  beforeAll(async () => {
    redis = await makeRedisClient({ url: process.env.REDIS_URL! })
  })

  afterAll(async () => {
    await redis.quit()
  })

  afterEach(async () => {
    const keys = await redis.keys('oriel_cache_test:*')
    if (keys.length > 0) await redis.unlink(...keys)
  })

  const makeRepo = () => new RedisRepository(new RedisStore(redis, 'oriel_cache_test:'))

  test('touch() sets a present key\'s expiry and keeps its value; a missing key is false and nothing is made', async () => {
    const store = new RedisStore(redis, 'oriel_cache_test:')
    await store.put('touched', 'v', 60)
    expect(await store.touch('touched', 2)).toBe(true)
    const ttl = await redis.pttl('oriel_cache_test:touched')
    expect(ttl).toBeGreaterThan(0)
    expect(ttl).toBeLessThanOrEqual(2000)
    expect(await store.get('touched')).toBe('v')
    expect(await store.touch('absent', 60)).toBe(false)
    expect(await redis.exists('oriel_cache_test:absent')).toBe(0)
  })

  test('get/put/has/forget round-trip through real redis', async () => {
    const repo = makeRepo()
    await repo.put('user', { name: 'Ann' }, 60)
    expect(await repo.get('user')).toEqual({ name: 'Ann' })
    expect(await repo.has('user')).toBe(true)
    expect(await repo.forget('user')).toBe(true)
    expect(await repo.get('user')).toBeUndefined()
  })

  test('add is atomic (SET NX): exactly one of two concurrent adds wins', async () => {
    const repo = makeRepo()
    const [a, b] = await Promise.all([repo.add('race', 'a', 60), repo.add('race', 'b', 60)])
    expect([a, b].filter(Boolean)).toHaveLength(1)
  })

  test('increment on a missing key starts at 0, native INCRBY semantics', async () => {
    const repo = makeRepo()
    expect(await repo.increment('hits')).toBe(1)
    expect(await repo.increment('hits', 4)).toBe(5)
  })

  test("flush only clears this store's prefix", async () => {
    const repo = makeRepo()
    await repo.put('a', 1, 60)
    await redis.set('unrelated:key', 'untouched')
    expect(await repo.flush()).toBe(true)
    expect(await repo.get('a')).toBeUndefined()
    expect(await redis.get('unrelated:key')).toBe('untouched')
    await redis.unlink('unrelated:key')
  })

  describe('RedisLock', () => {
    test('SET NX PX acquisition, and a Lua-scripted owner-checked release', async () => {
      const a = new RedisLock(redis, 'oriel_cache_test:lock:job', 10, 'owner-a')
      const b = new RedisLock(redis, 'oriel_cache_test:lock:job', 10, 'owner-b')
      expect(await a.get()).toBe(true)
      expect(await b.get()).toBe(false)
      expect(await b.release()).toBe(false)
      expect(await a.release()).toBe(true)
      expect(await b.get()).toBe(true)
      await b.forceRelease()
    })

    test('block() throws LockTimeoutError when it cannot acquire in time', async () => {
      const holder = new RedisLock(redis, 'oriel_cache_test:lock:busy', 10, 'holder')
      await holder.get()
      await expect(new RedisLock(redis, 'oriel_cache_test:lock:busy', 10).block(0.2)).rejects.toThrow(LockTimeoutError)
      await holder.release()
    })
  })

  describe('tags (Review Focus #5: flushing one tag must not affect unrelated tags)', () => {
    test('tagged entries are isolated from the base store and from other tag combinations', async () => {
      const repo = makeRepo()
      const people = repo.tags('people')
      const articles = repo.tags('articles')
      await people.put('1', { name: 'Ann' }, 60)
      await articles.put('1', { title: 'Hello' }, 60)
      await repo.put('1', 'untagged', 60)

      expect(await people.get('1')).toEqual({ name: 'Ann' })
      expect(await articles.get('1')).toEqual({ title: 'Hello' })
      expect(await repo.get('1')).toBe('untagged')
    })

    test("touch() sets a tagged key's expiry, and only that one's", async () => {
      const repo = makeRepo()
      const people = repo.tags('people')
      await people.put('1', 'ann', 60)
      await repo.put('1', 'untagged', 60)
      expect(await people.touch('1', 1)).toBe(true)
      expect(await people.get('1')).toBe('ann')
      expect(await people.touch('absent', 60)).toBe(false)
      expect(await people.has('absent')).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 1_200))
      expect(await people.get('1')).toBeUndefined()
      expect(await repo.get('1')).toBe('untagged')
    })

    test('flushing a tag only invalidates entries tagged with it', async () => {
      const repo = makeRepo()
      const people = repo.tags('people')
      const articles = repo.tags('articles')
      await people.put('1', 'ann', 60)
      await articles.put('1', 'hello', 60)

      await people.flush()

      expect(await people.get('1')).toBeUndefined()
      expect(await articles.get('1')).toBe('hello')
    })

    test('a lock acquired through a tagged repository is still owner-checked', async () => {
      const tagged = makeRepo().tags('jobs')
      const lock = tagged.lock('import', 10, 'owner-a')
      expect(await lock.get()).toBe(true)
      expect(await tagged.lock('import', 10, 'owner-b').get()).toBe(false)
      await lock.release()
    })
  })

  describe('lock names use the cache prefix', () => {
    test('the lock key is prefixed, and two prefixes never collide', async () => {
      const a = new RedisRepository(new RedisStore(redis, 'oriel_cache_test:a:'))
      const b = new RedisRepository(new RedisStore(redis, 'oriel_cache_test:b:'))
      const lockA = a.lock('deploy', 10, 'owner-a')
      const lockB = b.lock('deploy', 10, 'owner-b')
      expect(await lockA.get()).toBe(true)
      expect(await lockB.get()).toBe(true)
      expect(await redis.get('oriel_cache_test:a:deploy')).toBe('owner-a')
      expect(await redis.get('deploy')).toBeNull()
      await lockA.release()
      await lockB.release()
    })

    test('a tagged repository locks under the same base prefix', async () => {
      const lock = makeRepo().tags('jobs').lock('sync', 10, 'owner-t')
      expect(await lock.get()).toBe(true)
      expect(await redis.get('oriel_cache_test:sync')).toBe('owner-t')
      await lock.release()
    })
  })
})
