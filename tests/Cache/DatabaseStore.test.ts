import { DatabaseStore } from '@orieljs/cache'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager, FakeQueryBuilder } from './support/FakeDatabase'

let db: FakeDatabaseManager
let store: DatabaseStore

beforeEach(() => {
  db = new FakeDatabaseManager()
  store = new DatabaseStore(db.connection(), 'cache')
})

describe('get/put', () => {
  test('put then get round-trips the value', async () => {
    await store.put('user:1', { name: 'Ann' }, 60)
    expect(await store.get('user:1')).toEqual({ name: 'Ann' })
  })

  test('missing keys return undefined', async () => {
    expect(await store.get('nope')).toBeUndefined()
  })

  test('expired rows are deleted on read and return undefined', async () => {
    await store.put('short', 'v', -1) // already expired (writes with a past expiration)
    expect(await store.get('short')).toBeUndefined()
    expect(await db.connection().table('cache').where('key', 'short').first()).toBeUndefined()
  })

  test('an expired read never deletes a row another process has just rewritten', async () => {
    // Between our read (which sees the expired row) and our cleanup delete, another process put()s a fresh
    // value under the same key. The cleanup delete must only remove rows that are still expired.
    await store.put('fresh', 'old', -1)
    const original = FakeQueryBuilder.prototype.first
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'first').mockImplementationOnce(async function (
      this: FakeQueryBuilder,
    ) {
      const expired = { ...(await original.call(this)) }
      await store.put('fresh', 'new', 60)
      return expired
    })
    try {
      expect(await store.get('fresh')).toBeUndefined()
    } finally {
      spy.mockRestore()
    }
    expect(await store.get('fresh')).toBe('new')
  })
})

describe('add', () => {
  test('only stores when missing or expired', async () => {
    expect(await store.add('once', 'a', 60)).toBe(true)
    expect(await store.add('once', 'b', 60)).toBe(false)
    expect(await store.get('once')).toBe('a')
  })

  test('re-add succeeds once the row has expired', async () => {
    await store.put('renew', 'a', -1)
    expect(await store.add('renew', 'b', 60)).toBe(true)
    expect(await store.get('renew')).toBe('b')
  })

  test('add() with no ttl stores forever', async () => {
    expect(await store.add('perm', 'v')).toBe(true)
    expect(await store.get('perm')).toBe('v')
  })

  test('a concurrent first insert on the same key returns false instead of throwing (B10)', async () => {
    // Another process inserts the key just before our own insert. Our insert hits the unique constraint and
    // add() falls back to a conditional update that only succeeds on an expired row, so it returns false.
    // The fake aborts a transaction after a failed statement (as Postgres does), so this also fails if the
    // fallback ever runs inside the same transaction as the failed insert.
    const original = FakeQueryBuilder.prototype.insertOrIgnore
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'insertOrIgnore').mockImplementationOnce(async function (
      this: FakeQueryBuilder,
      values,
    ) {
      ;(this as unknown as { rows: { key: string; value: string; expiration: number }[] }).rows.push({
        key: 'race',
        value: JSON.stringify('winner'),
        expiration: Math.floor(Date.now() / 1000) + 60,
      })
      return original.call(this, values)
    })
    try {
      expect(await store.add('race', 'loser', 60)).toBe(false)
      expect(await store.get('race')).toBe('winner')
    } finally {
      spy.mockRestore()
    }
  })

  test('concurrent adds on a new key: exactly one wins, none throw', async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => store.add('crowd', n, 60)))
    expect(results.filter(Boolean)).toHaveLength(1)
  })
})

describe('the fake connection models Postgres transactions', () => {
  test('a failed statement aborts the rest of the transaction', async () => {
    await store.put('dupe', 1, 60)
    await expect(
      db.connection().transaction(async (trx) => {
        await trx.table('cache').insert({ key: 'dupe', value: '2', expiration: 0 }).catch(() => undefined)
        return trx.table('cache').where('key', 'dupe').first()
      }),
    ).rejects.toThrow(/transaction is aborted/)
  })
})

describe('increment/decrement', () => {
  test('increment on a missing key starts at 0', async () => {
    expect(await store.increment('hits', 1)).toBe(1)
    expect(await store.increment('hits', 4)).toBe(5)
    expect(await store.decrement('hits', 2)).toBe(3)
  })

  test('a concurrent first insert on the same key retries instead of throwing (B10)', async () => {
    // Same race as add(): two writers' increment() calls on a brand-new key both see no existing row under
    // lockForUpdate() (first() returns undefined here), then both attempt insert(). The loser's insert() throws
    // a unique-constraint violation; increment() must retry once, this time seeing the row the winner just
    // created, and apply `by` on top of it instead of throwing or silently dropping the value.
    const original = FakeQueryBuilder.prototype.first
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'first').mockImplementationOnce(async function (
      this: FakeQueryBuilder,
    ) {
      const result = await original.call(this)
      ;(this as unknown as { rows: { key: string; value: string; expiration: number }[] }).rows.push({
        key: 'race-incr',
        value: JSON.stringify(5),
        expiration: Math.floor(Date.now() / 1000) + 60,
      })
      return result
    })
    try {
      expect(await store.increment('race-incr', 3)).toBe(8)
      expect(await store.get('race-incr')).toBe(8)
    } finally {
      spy.mockRestore()
    }
  })

  test('a MySQL deadlock on a new key, three times running, still counts: the transaction runs again', async () => {
    // On MySQL, two lockForUpdate() reads of a missing key take gap locks, and their inserts can deadlock; InnoDB rolls
    // one back. With many writers at once the rerun can meet another one, so one retry is not enough.
    const deadlock = () => Object.assign(new Error('Deadlock found when trying to get lock; try restarting transaction'), { code: 'ER_LOCK_DEADLOCK', errno: 1213 })
    const original = FakeQueryBuilder.prototype.insert
    let failures = 3
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'insert').mockImplementation(async function (this: FakeQueryBuilder, ...args) {
      if (failures-- > 0) throw deadlock()
      return original.apply(this, args)
    })
    try {
      expect(await store.increment('deadlocked', 2)).toBe(2)
      expect(await store.get('deadlocked')).toBe(2)
    } finally {
      spy.mockRestore()
    }
  })

  test('increment() gives up after five reruns and throws the last error', async () => {
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'insert').mockRejectedValue(new Error('still failing'))
    try {
      await expect(store.increment('stuck', 1)).rejects.toThrow('still failing')
      expect(spy).toHaveBeenCalledTimes(6)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('forget/flush/many', () => {
  test('forget deletes the row', async () => {
    await store.put('x', 1, 60)
    expect(await store.forget('x')).toBe(true)
    expect(await store.get('x')).toBeUndefined()
  })

  test('flush clears every row', async () => {
    await store.put('a', 1, 60)
    await store.put('b', 2, 60)
    expect(await store.flush()).toBe(true)
    expect(await store.get('a')).toBeUndefined()
  })

  test('many returns only present, unexpired keys', async () => {
    await store.put('a', 1, 60)
    await store.put('b', 2, -1)
    expect(await store.many(['a', 'b', 'c'])).toEqual({ a: 1 })
  })

  test('many([]) returns {} without querying', async () => {
    const spy = vi.spyOn(FakeQueryBuilder.prototype, 'whereIn')
    try {
      expect(await store.many([])).toEqual({})
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('prefix', () => {
  test('two prefixed stores over the same table do not collide', async () => {
    const a = new DatabaseStore(db.connection(), 'cache', 'a_')
    const b = new DatabaseStore(db.connection(), 'cache', 'b_')
    await a.put('x', 1, 60)
    expect(await b.get('x')).toBeUndefined()
  })
})

describe('inside the caller\'s transaction', () => {
  test('a losing add() returns false and leaves the transaction usable (Postgres 25P02)', async () => {
    await db.connection().transaction(async (trx) => {
      const inside = new DatabaseStore(trx, 'cache')
      expect(await inside.add('k', 'first', 60)).toBe(true)
      expect(await inside.add('k', 'second', 60)).toBe(false)
      expect(await inside.get('k')).toBe('first')
    })
  })

  test('concurrent add() calls of one key inside a transaction: one wins and none breaks the transaction', async () => {
    await db.connection().transaction(async (trx) => {
      const inside = new DatabaseStore(trx, 'cache')
      const results = await Promise.all([1, 2, 3, 4, 5].map((i) => inside.add('k', i, 60)))
      expect(results.filter(Boolean)).toHaveLength(1)
      expect(await inside.get('k')).toBe(results.indexOf(true) + 1)
    })
  })
})

describe('touch', () => {
  afterEach(() => void vi.useRealTimers())

  test('touch() sets the expiry of a present key and keeps its value', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await store.put('k', 'v', 10)
    expect(await store.touch('k', 60)).toBe(true)
    vi.advanceTimersByTime(30_000)
    expect(await store.get('k')).toBe('v')
    expect(await store.touch('k', 5)).toBe(true)
    vi.advanceTimersByTime(6_000)
    expect(await store.get('k')).toBeUndefined()
  })

  test('touch() on a missing or expired key is false and creates nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    expect(await store.touch('missing', 60)).toBe(false)
    expect(await store.get('missing')).toBeUndefined()
    await store.put('gone', 'v', 1)
    vi.advanceTimersByTime(2_000)
    expect(await store.touch('gone', 60)).toBe(false)
    expect(await store.get('gone')).toBeUndefined()
  })
})
