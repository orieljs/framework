import { Cache, CacheRateLimiter, CacheRepositoryImpl, Connection, DatabaseLock, DatabaseStore, RateLimiter, Str } from '@orieljs/framework'
import { ConfigRepository, DatabaseManager as DatabaseManagerToken, type Application as AppContract } from '@orieljs/framework/contracts'
import { RefreshDatabase, RefreshDatabaseState } from '@orieljs/framework/testing'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Post } from './fixtures/app/app/Models/Post'
import { IntegrationTest, MysqlIntegrationTest, pgSchema, PostgresIntegrationTest } from './support/IntegrationTest'

const fresh = () => void (RefreshDatabaseState.migrated = false)

/** The cache store a backend uses, set on top of the variant's own configuration. */
function useCache(app: AppContract, store: 'database' | 'redis', prefix: string): void {
  const config = app.make(ConfigRepository)
  config.set('cache.default', store)
  config.set('cache.prefix', prefix)
  config.set(`cache.stores.${store}.prefix`, prefix)
  if (store === 'redis') config.set('database.redis.cache.url', process.env.REDIS_URL)
}

class SqliteCacheTest extends IntegrationTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    useCache(app, 'database', 'it_cache_sqlite_')
  }
}

class PostgresCacheTest extends PostgresIntegrationTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    useCache(app, 'database', 'it_cache_pg_')
  }
}

class MysqlCacheTest extends MysqlIntegrationTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    useCache(app, 'database', 'it_cache_mysql_')
  }
}

class RedisCacheTest extends IntegrationTest {
  // A prefix unique to this run: only our keys are removed when the test is done.
  readonly prefix = `it_cache_redis_${Str.random(8)}_`

  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    useCache(app, 'redis', this.prefix)
  }

  override async tearDown(): Promise<void> {
    await Cache.flush()
    await super.tearDown()
  }
}

/** The same behaviour on every backend. */
function suite(t: IntegrationTest): void {
  test('touch() keeps a present key with its value and a new expiry; a missing key is false', async () => {
    await Cache.put('touched', 'v', 60)
    expect(await Cache.touch('touched', 120)).toBe(true)
    expect(await Cache.get('touched')).toBe('v')
    expect(await Cache.touch('touch-missing', 60)).toBe(false)
    expect(await Cache.has('touch-missing')).toBe(false)
  })

  test('touch() twice in the same second is true both times', async () => {
    await Cache.put('twice', 'v', 60)
    expect([await Cache.touch('twice', 120), await Cache.touch('twice', 120)]).toEqual([true, true])
  })

  test('touch() gives a count made by increment(), which has no expiry, one that ends', async () => {
    await Cache.increment('made')
    expect(await Cache.touch('made', 1)).toBe(true)
    await Cache.increment('made')
    expect(await Cache.get('made')).toBe(2)
    await new Promise((resolve) => setTimeout(resolve, 2_100))
    expect(await Cache.get('made')).toBeUndefined()
  })

  test('increments at once all count', async () => {
    await Promise.all(Array.from({ length: 20 }, () => Cache.increment('hits')))
    expect(await Cache.get('hits')).toBe(20)
  })

  test('attempt() at once: 20 tries, 5 run', async () => {
    let calls = 0
    await Promise.all(Array.from({ length: 20 }, () => RateLimiter.attempt('burst', 5, () => void calls++)))
    expect([calls, await RateLimiter.attempts('burst')]).toEqual([5, 5])
  })

  test('two concurrent lock holders: only one gets the lock', async () => {
    const [a, b] = [Cache.lock('report', 10), Cache.lock('report', 10)]
    const results = await Promise.all([a.get(), b.get()])
    expect(results.filter(Boolean)).toHaveLength(1)
    await (results[0] ? a : b).release()
    expect(await Cache.lock('report', 10).get()).toBe(true)
  })

  test('a lock is only released by its owner', async () => {
    const holder = Cache.lock('owned', 10)
    await holder.get()
    expect(await Cache.lock('owned', 10).release()).toBe(false)
    expect(await Cache.lock('owned', 10).get()).toBe(false)
    expect(await holder.release()).toBe(true)
  })

  test('an expired lock can be taken over', async () => {
    // Expirations are whole seconds (as in Laravel), so a 1-second lock can expire at the next second boundary, a
    // moment after it was taken. Two seconds leave at least one before the second attempt.
    expect(await Cache.lock('short', 2).get()).toBe(true)
    expect(await Cache.lock('short', 2).get()).toBe(false)
    await new Promise((r) => setTimeout(r, 2100))
    expect(await Cache.lock('short', 10).get()).toBe(true)
  })

  test('concurrent add() of the same key: exactly one wins, and its value stays', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => Cache.add('k', i, 60)))
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await Cache.get('k')).toBe(results.indexOf(true))
  })

  test('the transaction survives a failed add() and lock attempt', async () => {
    expect(await Cache.add('again', 1, 60)).toBe(true)
    expect(await Cache.add('again', 2, 60)).toBe(false)
    expect(await Cache.lock('again.lock', 10).get()).toBe(true)
    expect(await Cache.lock('again.lock', 10).get()).toBe(false)
    // A statement after the failures still works (Postgres would answer 25P02 once the transaction is aborted).
    expect(await Cache.get('again')).toBe(1)
    await t.assertDatabaseCount('posts', 0)
  })

  test('block() waits for a release, and times out with a Server error', async () => {
    const holder = Cache.lock('b', 10)
    await holder.get()
    await expect(Cache.lock('b', 10).block(1)).rejects.toMatchObject({ kind: 'Server', status: 500 })
    setTimeout(() => void holder.release(), 200)
    expect(await Cache.lock('b', 10).block(2, () => 'ran')).toBe('ran')
  })

  test('a cached query keeps its answer until the key is forgotten', async () => {
    const user = await t.user()
    const post = () => Post.create({ title: 'x', body: 'y', user_id: user.getKey() })
    await post()
    ;(await t.get('/cached')).assertOk().assertContent('1')
    await post()
    ;(await t.get('/cached')).assertOk().assertContent('1')
    await Cache.forget('posts.count')
    ;(await t.get('/cached')).assertOk().assertContent('2')
  })
}

/** The database store only: two apps sharing one cache table, their prefixes differing only where the _ is. */
function databaseFlush(t: IntegrationTest): void {
  test('flush leaves the keys of a prefix that differs only where the _ is', async () => {
    const connection = t.app.make(DatabaseManagerToken).connection() as unknown as Connection
    const mine = new DatabaseStore(connection, 'cache', 'app_cache_')
    const theirs = new DatabaseStore(connection, 'cache', 'appXcache_')
    await mine.put('a', 1, 60)
    await theirs.put('b', 2, 60)
    await mine.flush()
    expect(await mine.get('a')).toBeUndefined()
    expect(await theirs.get('b')).toBe(2)
  })
}

describe('SQLite :memory:', () => {
  beforeAll(fresh)
  const t = SqliteCacheTest.boot({ uses: [RefreshDatabase] })
  suite(t)
  databaseFlush(t)
})

/**
 * Inside RefreshDatabase's transaction every query shares one connection, so the tests above cannot race for real.
 * These use independent connections (each its own session or pooled connection) against the committed tables.
 */
function realRace(connect: () => Connection): void {
  const name = `race_${Str.random(12)}`
  const connections: Connection[] = []
  const open = () => {
    const connection = connect()
    connections.push(connection)
    return connection
  }
  afterAll(async () => {
    const cleanup = open()
    await cleanup.table('cache_locks').where('key', name).delete()
    await cleanup.table('cache').where('key', name).delete()
    await cleanup.table('cache').where('key', `${name}_other`).delete()
    await cleanup.table('cache').where('key', `${name}_count`).delete()
    await cleanup.table('cache').where('key', `${name}_attempt`).delete()
    await cleanup.table('cache').where('key', `${name}_attempt:timer`).delete()
    await Promise.all(connections.map((c) => c.disconnect()))
  })

  test('attempt() from independent connections: 20 tries, 5 run', async () => {
    const limiters = Array.from({ length: 20 }, () => {
      const store = new CacheRepositoryImpl(new DatabaseStore(open(), 'cache', ''))
      return new CacheRateLimiter(() => store)
    })
    let calls = 0
    await Promise.all(limiters.map((limiter) => limiter.attempt(`${name}_attempt`, 5, () => void calls++)))
    expect(calls).toBe(5)
  })

  test('increment() from independent connections: 20 at once give 20, and none throws', async () => {
    const stores = Array.from({ length: 20 }, () => new DatabaseStore(open(), 'cache', ''))
    const counts = await Promise.all(stores.map((store) => store.increment(`${name}_count`, 1)))
    expect([...counts].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(await stores[0]!.get(`${name}_count`)).toBe(20)
  })

  test('lock holders on independent connections: exactly one wins, every round', async () => {
    for (let round = 0; round < 5; round++) {
      const locks = Array.from({ length: 6 }, (_, i) => new DatabaseLock(open(), 'cache_locks', name, 10, `owner-${i}`))
      const results = await Promise.all(locks.map((lock) => lock.get()))
      expect(results.filter(Boolean)).toHaveLength(1)
      await locks[results.indexOf(true)]!.release()
    }
  })

  test('add() from independent connections: exactly one wins', async () => {
    const stores = Array.from({ length: 6 }, () => new DatabaseStore(open(), 'cache', ''))
    const results = await Promise.all(stores.map((store, i) => store.add(name, i, 60)))
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await stores[0]!.get(name)).toBe(results.indexOf(true))
  })

  test('transactions on one connection do not wait on each other for Cache calls, only on the database row', async () => {
    // Production shape: separate requests run their own transactions (separate sessions) on the one shared Connection.
    const connection = open()
    const other = `${name}_other`
    const holder = new DatabaseLock(connection, 'cache_locks', name, 10, 'holder')
    const contender = new DatabaseLock(connection, 'cache_locks', name, 10, 'contender')
    const store = new DatabaseStore(connection, 'cache', '')
    let holding!: () => void
    const held = new Promise<void>((resolve) => (holding = resolve))
    let go!: () => void
    const gate = new Promise<void>((resolve) => (go = resolve))

    const b = connection.transaction(async () => {
      expect(await holder.get()).toBe(true) // uncommitted row
      holding()
      await gate
      return store.add(other, 1, 60) // must not queue behind the contender
    })
    await held
    const a = connection.transaction(() => contender.get()) // blocks on the holder's row until it commits
    setTimeout(go, 300)
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('Cache calls of separate transactions deadlocked')), 8000)))
    try {
      expect(await Promise.race([Promise.all([a, b]), timeout])).toEqual([false, true])
    } finally {
      clearTimeout(timer)
    }
  })
}

describe.skipIf(!process.env.DB_PG_URL)('Postgres', () => {
  beforeAll(fresh)
  const t = PostgresCacheTest.boot({ uses: [RefreshDatabase] })
  suite(t)
  databaseFlush(t)
  realRace(() => new Connection('race', { driver: 'pgsql', url: process.env.DB_PG_URL, search_path: pgSchema() }))
})

describe.skipIf(!process.env.DB_MYSQL_URL)('MySQL', () => {
  beforeAll(fresh)
  const t = MysqlCacheTest.boot({ uses: [RefreshDatabase] })
  suite(t)
  databaseFlush(t)
  realRace(() => new Connection('race', { driver: 'mysql', url: process.env.DB_MYSQL_URL }))
})

describe.skipIf(!process.env.REDIS_URL)('Redis', () => {
  beforeAll(fresh)
  suite(RedisCacheTest.boot({ uses: [RefreshDatabase] }))
})
