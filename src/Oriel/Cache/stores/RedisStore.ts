import { createHash, randomUUID } from 'node:crypto'
import Redis from 'ioredis'
import { deserialize, roundTrip, serialize } from '../serialize'
import type { Store } from '../Store'

export interface RedisConfig {
  /** A prebuilt ioredis instance. A string here (Laravel's `'client' => 'phpredis'` style) is ignored. */
  client?: Redis | string
  url?: string
  [option: string]: unknown
}

/**
 * Builds an ioredis client from cache.stores.redis config: a prebuilt client, or a URL and/or raw ioredis
 * options. With a URL, the remaining options (db, password, lazyConnect...) are still passed through.
 */
export function makeRedisClient(config: RedisConfig): Redis {
  if (typeof config.client === 'object' && config.client !== null) return config.client
  const { client: _client, url, driver: _driver, prefix: _prefix, connection: _connection, ...options } = config
  if (typeof url === 'string') return new Redis(url, options)
  return new Redis(options)
}

/** Shared low-level redis primitives, parameterized only by the fully-computed key. No prefixing here on purpose:
 * RedisStore and RedisTaggedStore each compute their own keys and never rely on ioredis's `keyPrefix` client
 * option (which doesn't rewrite SCAN's MATCH pattern, making prefixed flush()/tag-namespace lookups unreliable). */
abstract class RedisPrimitives {
  protected constructor(protected readonly redis: Redis) {}

  protected async rawGet(key: string): Promise<unknown> {
    const raw = await this.redis.get(key)
    return raw === null ? undefined : deserialize(raw)
  }

  protected async rawMany(keys: string[]): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {}
    const values = await this.redis.mget(...keys)
    const result: Record<string, unknown> = {}
    keys.forEach((key, i) => {
      const raw = values[i]
      if (raw !== null && raw !== undefined) result[key] = deserialize(raw)
    })
    return result
  }

  protected async rawPut(key: string, value: unknown, ms?: number): Promise<boolean> {
    if (ms === undefined) await this.redis.set(key, serialize(roundTrip(value)))
    else await this.redis.set(key, serialize(roundTrip(value)), 'PX', Math.max(1, Math.round(ms)))
    return true
  }

  protected async rawAdd(key: string, value: unknown, ms?: number): Promise<boolean> {
    const result =
      ms === undefined
        ? await this.redis.set(key, serialize(roundTrip(value)), 'NX')
        : await this.redis.set(key, serialize(roundTrip(value)), 'PX', Math.max(1, Math.round(ms)), 'NX')
    return result === 'OK'
  }

  protected rawIncrement(key: string, by: number): Promise<number> {
    return this.redis.incrby(key, by)
  }

  protected async rawForget(key: string): Promise<boolean> {
    return (await this.redis.del(key)) > 0
  }
}

export class RedisStore extends RedisPrimitives implements Store {
  constructor(
    redis: Redis,
    private readonly keyPrefix: string = '',
  ) {
    super(redis)
  }

  private k(key: string): string {
    return this.keyPrefix + key
  }

  getPrefix(): string {
    return this.keyPrefix
  }

  get(key: string): Promise<unknown> {
    return this.rawGet(this.k(key))
  }

  async many(keys: string[]): Promise<Record<string, unknown>> {
    const prefixed = keys.map((key) => this.k(key))
    const found = await this.rawMany(prefixed)
    const result: Record<string, unknown> = {}
    keys.forEach((key, i) => {
      const p = prefixed[i]!
      if (p in found) result[key] = found[p]
    })
    return result
  }

  put(key: string, value: unknown, seconds: number): Promise<boolean> {
    return this.rawPut(this.k(key), value, seconds * 1000)
  }

  putForever(key: string, value: unknown): Promise<boolean> {
    return this.rawPut(this.k(key), value)
  }

  add(key: string, value: unknown, seconds?: number): Promise<boolean> {
    return this.rawAdd(this.k(key), value, seconds === undefined ? undefined : seconds * 1000)
  }

  increment(key: string, by: number): Promise<number> {
    return this.rawIncrement(this.k(key), by)
  }

  decrement(key: string, by: number): Promise<number> {
    return this.rawIncrement(this.k(key), -by)
  }

  forget(key: string): Promise<boolean> {
    return this.rawForget(this.k(key))
  }

  async flush(): Promise<boolean> {
    let cursor = '0'
    do {
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', `${this.keyPrefix}*`, 'COUNT', 200)
      cursor = next
      if (keys.length > 0) await this.redis.unlink(...keys)
    } while (cursor !== '0')
    return true
  }

  tags(names: string[]): RedisTaggedStore {
    return new RedisTaggedStore(this.redis, this.keyPrefix, names)
  }
}

/**
 * A namespaced view of the same redis database. Every tag has a version (a random id); the namespace is a hash
 * of the sorted tag=version pairs. flush() bumps every tag's version, orphaning previously-namespaced entries
 * (they aren't deleted — they expire on their own TTL) — this is Laravel's actual TagSet::reset() behaviour.
 */
export class RedisTaggedStore extends RedisPrimitives implements Store {
  constructor(
    redis: Redis,
    private readonly keyPrefix: string,
    private readonly tagNames: string[],
  ) {
    super(redis)
  }

  private async tagVersion(name: string): Promise<string> {
    const key = `${this.keyPrefix}tag:${name}:version`
    const existing = await this.redis.get(key)
    if (existing !== null) return existing
    const version = randomUUID()
    const set = await this.redis.set(key, version, 'NX')
    return set === 'OK' ? version : ((await this.redis.get(key)) ?? version)
  }

  private async namespace(): Promise<string> {
    const versions = await Promise.all(this.tagNames.map((name) => this.tagVersion(name)))
    const joined = this.tagNames.map((name, i) => `${name}=${versions[i]}`).sort().join('|')
    return createHash('sha1').update(joined).digest('hex').slice(0, 16)
  }

  private async k(key: string): Promise<string> {
    return `${this.keyPrefix}tags:${await this.namespace()}:${key}`
  }

  async get(key: string): Promise<unknown> {
    return this.rawGet(await this.k(key))
  }

  async many(keys: string[]): Promise<Record<string, unknown>> {
    const prefixed = await Promise.all(keys.map((key) => this.k(key)))
    const found = await this.rawMany(prefixed)
    const result: Record<string, unknown> = {}
    keys.forEach((key, i) => {
      const p = prefixed[i]!
      if (p in found) result[key] = found[p]
    })
    return result
  }

  async put(key: string, value: unknown, seconds: number): Promise<boolean> {
    return this.rawPut(await this.k(key), value, seconds * 1000)
  }

  async putForever(key: string, value: unknown): Promise<boolean> {
    return this.rawPut(await this.k(key), value)
  }

  async add(key: string, value: unknown, seconds?: number): Promise<boolean> {
    return this.rawAdd(await this.k(key), value, seconds === undefined ? undefined : seconds * 1000)
  }

  async increment(key: string, by: number): Promise<number> {
    return this.rawIncrement(await this.k(key), by)
  }

  async decrement(key: string, by: number): Promise<number> {
    return this.rawIncrement(await this.k(key), -by)
  }

  async forget(key: string): Promise<boolean> {
    return this.rawForget(await this.k(key))
  }

  async flush(): Promise<boolean> {
    await Promise.all(this.tagNames.map((name) => this.redis.set(`${this.keyPrefix}tag:${name}:version`, randomUUID())))
    return true
  }
}
