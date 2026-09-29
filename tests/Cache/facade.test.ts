import { CacheManager as CacheManagerToken, ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Cache, cache, CacheManager } from '@orieljs/cache'
import { afterEach, expect, test } from 'vitest'

class MemoryConfig implements ConfigRepository {
  constructor(private items: Record<string, unknown> = {}) {}
  has(k: string) { return k in this.items }
  get<T>(k: string, d?: T) { return (this.items[k] ?? d) as T }
  set(k: string | Record<string, unknown>, v?: unknown) { if (typeof k === 'string') this.items[k] = v; else Object.assign(this.items, k) }
  push() {}
  all() { return this.items }
}

function boot() {
  const container = new Container()
  container.instance(
    ConfigRepository,
    new MemoryConfig({ cache: { default: 'memory', prefix: '', stores: { memory: { driver: 'memory' } } } }),
  )
  container.instance(CacheManagerToken, new CacheManager(container))
  Container.setInstance(container)
  return container
}

afterEach(() => Container.setInstance(undefined))

test('the Cache facade proxies to the resolved CacheManager', async () => {
  boot()
  await Cache.put('greeting', 'hi', 60)
  expect(await Cache.get('greeting')).toBe('hi')
})

test('cache() with no args returns the manager', () => {
  boot()
  expect(cache()).toBeInstanceOf(CacheManager)
})

test("cache('key') reads a value", async () => {
  boot()
  await Cache.put('x', 42, 60)
  expect(await cache('x')).toBe(42)
})

test('cache({ key: value }, ttl) writes one or more values and returns success', async () => {
  boot()
  expect(await cache({ a: 1, b: 2 }, 60)).toBe(true)
  expect(await cache('a')).toBe(1)
  expect(await cache('b')).toBe(2)
})
