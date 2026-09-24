import { Application, ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ServiceProvider } from '@orieljs/support'
import { expect, test } from 'vitest'

class MemoryConfig implements ConfigRepository {
  constructor(private items: Record<string, unknown> = {}) {}
  has(k: string) { return k in this.items }
  get<T>(k: string, d?: T) { return (this.items[k] ?? d) as T }
  set(k: string | Record<string, unknown>, v?: unknown) { if (typeof k === 'string') this.items[k] = v; else Object.assign(this.items, k) }
  push() {}
  all() { return this.items }
}

test('mergeConfigFrom keeps app values and fills in package defaults (shallow, like Laravel)', () => {
  const app = new Container() as unknown as Application
  const config = new MemoryConfig({ cache: { default: 'redis' } })
  app.instance(ConfigRepository, config)

  class CacheServiceProvider extends ServiceProvider {
    override register() { this.mergeConfigFrom({ default: 'memory', prefix: 'oriel_' }, 'cache') }
  }
  new CacheServiceProvider(app).register()
  expect(config.get('cache')).toEqual({ default: 'redis', prefix: 'oriel_' })
})

test('register() and boot() are optional no-ops', async () => {
  class Empty extends ServiceProvider {}
  const p = new Empty(new Container() as unknown as Application)
  expect(p.register()).toBeUndefined()
  expect(await p.boot()).toBeUndefined()
})
