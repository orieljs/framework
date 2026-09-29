import { GenericLock, LockTimeoutError, MemoryStore } from '@orieljs/cache'
import { beforeEach, describe, expect, test } from 'vitest'

let store: MemoryStore

beforeEach(() => {
  store = new MemoryStore()
})

describe('get', () => {
  test('acquires when free, and a second attempt fails while held', async () => {
    const a = new GenericLock(store, 'reports:generate', 10)
    const b = new GenericLock(store, 'reports:generate', 10)
    expect(await a.get()).toBe(true)
    expect(await b.get()).toBe(false)
  })

  test('get(callback) runs the callback and releases automatically', async () => {
    const result = await new GenericLock(store, 'job', 10).get(() => 'done')
    expect(result).toBe('done')
    expect(await new GenericLock(store, 'job', 10).get()).toBe(true) // free again
  })

  test('get(callback) releases even when the callback throws', async () => {
    const lock = new GenericLock(store, 'job', 10)
    await expect(lock.get(() => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(await new GenericLock(store, 'job', 10).get()).toBe(true)
  })
})

describe('release (Review Focus #4: owner-checked — the scheduler and unique jobs depend on this)', () => {
  test('release() only succeeds for the owner that acquired it', async () => {
    const a = new GenericLock(store, 'schedule:report', 10, 'worker-a')
    const b = new GenericLock(store, 'schedule:report', 10, 'worker-b')
    expect(await a.get()).toBe(true)
    expect(await b.release()).toBe(false)
    expect(await a.release()).toBe(true)
    expect(await b.get()).toBe(true)
  })

  test('forceRelease() releases regardless of owner', async () => {
    const a = new GenericLock(store, 'x', 10, 'worker-a')
    await a.get()
    await new GenericLock(store, 'x', 10, 'worker-b').forceRelease()
    expect(await new GenericLock(store, 'x', 10, 'worker-c').get()).toBe(true)
  })

  test('owner() returns the given owner, or a random one', () => {
    expect(new GenericLock(store, 'x', 10, 'mine').owner()).toBe('mine')
    expect(new GenericLock(store, 'x', 10).owner()).toHaveLength(20)
  })
})

describe('block', () => {
  test('acquires immediately when free', async () => {
    expect(await new GenericLock(store, 'x', 10).block(1)).toBe(true)
  })

  test('waits for a concurrently-held lock to be released, then acquires', async () => {
    const holder = new GenericLock(store, 'x', 10)
    await holder.get()
    const blocked = new GenericLock(store, 'x', 10).block(1)
    await new Promise((r) => setTimeout(r, 20))
    await holder.release()
    expect(await blocked).toBe(true)
  })

  test('throws LockTimeoutError when the deadline passes', async () => {
    const holder = new GenericLock(store, 'x', 10)
    await holder.get()
    await expect(new GenericLock(store, 'x', 10).block(0.1)).rejects.toThrow(LockTimeoutError)
  })

  test('block(seconds, callback) runs the callback once acquired, then releases', async () => {
    const result = await new GenericLock(store, 'x', 10).block(1, () => 'ran')
    expect(result).toBe('ran')
    expect(await new GenericLock(store, 'x', 10).get()).toBe(true)
  })
})

describe('shares the store keyspace with regular cache entries (documented Laravel behaviour)', () => {
  test('a lock and a cache entry of the same name collide, like Cache::lock() in Laravel', async () => {
    const lock = new GenericLock(store, 'same-name', 10, 'owner')
    await lock.get()
    expect(await store.get('same-name')).toBe('owner')
  })
})
