import { DatabaseLock, LockTimeoutError } from '@orieljs/cache'
import { beforeEach, expect, test, vi } from 'vitest'
import { FakeDatabaseManager, FakeQueryBuilder } from './support/FakeDatabase'

let db: FakeDatabaseManager

beforeEach(() => {
  db = new FakeDatabaseManager()
})

test('uses a dedicated cache_locks table, separate from cache', async () => {
  const lock = new DatabaseLock(db.connection(), 'cache_locks', 'reports:generate', 10, 'owner-a')
  expect(await lock.get()).toBe(true)
  expect(await db.connection().table('cache_locks').where('key', 'reports:generate').first()).toMatchObject({ owner: 'owner-a' })
  expect(await db.connection().table('cache').where('key', 'reports:generate').first()).toBeUndefined()
})

test('a second attempt fails while held, and release is owner-checked (Review Focus #4)', async () => {
  const a = new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-a')
  const b = new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-b')
  expect(await a.get()).toBe(true)
  expect(await b.get()).toBe(false)
  expect(await b.release()).toBe(false)
  expect(await a.release()).toBe(true)
  expect(await b.get()).toBe(true)
})

test('forceRelease() ignores ownership', async () => {
  const a = new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-a')
  await a.get()
  await new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-b').forceRelease()
  expect(await new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-c').get()).toBe(true)
})

test('block() throws LockTimeoutError when it cannot acquire in time', async () => {
  const holder = new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'holder')
  await holder.get()
  await expect(new DatabaseLock(db.connection(), 'cache_locks', 'x', 10).block(0.1)).rejects.toThrow(LockTimeoutError)
})

test('re-acquires once the previous lock has expired', async () => {
  const a = new DatabaseLock(db.connection(), 'cache_locks', 'x', -1, 'worker-a') // already expired
  await a.get()
  expect(await new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'worker-b').get()).toBe(true)
})

test('a concurrent first insert on the same key returns false instead of throwing (B10)', async () => {
  // Another worker inserts the lock row just before our own insert. Our insert hits the unique constraint and
  // acquire() falls back to a conditional update that only takes over an expired lock, so it returns false.
  // The fake aborts a transaction after a failed statement (as Postgres does), so this also fails if the
  // fallback ever runs inside the same transaction as the failed insert.
  const original = FakeQueryBuilder.prototype.insertOrIgnore
  const spy = vi.spyOn(FakeQueryBuilder.prototype, 'insertOrIgnore').mockImplementationOnce(async function (
    this: FakeQueryBuilder,
    values,
  ) {
    ;(this as unknown as { rows: { key: string; owner: string; expiration: number }[] }).rows.push({
      key: 'race',
      owner: 'winner',
      expiration: Math.floor(Date.now() / 1000) + 60,
    })
    return original.call(this, values)
  })
  try {
    const loser = new DatabaseLock(db.connection(), 'cache_locks', 'race', 60, 'loser')
    expect(await loser.get()).toBe(false)
    expect(await db.connection().table('cache_locks').where('key', 'race').first()).toMatchObject({ owner: 'winner' })
  } finally {
    spy.mockRestore()
  }
})

test('five concurrent acquires on a free lock: exactly one wins, none throw', async () => {
  const locks = [1, 2, 3, 4, 5].map((n) => new DatabaseLock(db.connection(), 'cache_locks', 'crowd', 60, `w${n}`))
  const results = await Promise.all(locks.map((lock) => lock.get()))
  expect(results.filter(Boolean)).toHaveLength(1)
})

test('an unexpired lock is not re-acquired by the same owner (no re-entry)', async () => {
  const a = new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'same')
  expect(await a.get()).toBe(true)
  expect(await new DatabaseLock(db.connection(), 'cache_locks', 'x', 10, 'same').get()).toBe(false)
})

test('a losing attempt inside the caller\'s transaction returns false and leaves the transaction usable (Postgres 25P02)', async () => {
  await db.connection().transaction(async (trx) => {
    const a = new DatabaseLock(trx, 'cache_locks', 'x', 10, 'worker-a')
    const b = new DatabaseLock(trx, 'cache_locks', 'x', 10, 'worker-b')
    expect(await a.get()).toBe(true)
    expect(await b.get()).toBe(false)
    expect(await a.release()).toBe(true)
    expect(await b.get()).toBe(true)
  })
})

test('concurrent attempts inside a transaction: one wins and none breaks the transaction', async () => {
  await db.connection().transaction(async (trx) => {
    const locks = [1, 2, 3, 4, 5].map((i) => new DatabaseLock(trx, 'cache_locks', 'x', 10, `worker-${i}`))
    const results = await Promise.all(locks.map((lock) => lock.get()))
    expect(results.filter(Boolean)).toHaveLength(1)
  })
})
