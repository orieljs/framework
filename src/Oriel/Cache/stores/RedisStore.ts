import { createHash, randomUUID } from 'node:crypto'
import type { Redis } from 'ioredis'
import { importOptional } from '@orieljs/support'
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
 * options. With a URL, the remaining options (db, password, lazyConnect...) are still passed through. ioredis is an
 * optional package, imported here, the first time a store needs a client: without it, this throws
 * MissingPackageError, saying to install it. A prebuilt client imports nothing.
 */
export async function makeRedisClient(config: RedisConfig): Promise<Redis> {
  if (typeof config.client === 'object' && config.client !== null) return config.client
  const { Redis } = await importOptional('ioredis', 'The redis cache store', () => import('ioredis'))
  const { client: _client, url, driver: _driver, prefix: _prefix, connection: _connection, ...options } = config
  if (typeof url === 'string') return new Redis(url, options)
  return new Redis(options)
}

/**
 * A store's client: one given, or one made at first use (and kept), so ioredis is only imported when it's needed. A
 * client given is there from the start, so the app's shutdown quits it as soon as its store is built.
 */
export class RedisConnection {
  #client: Promise<Redis> | undefined

  constructor(private readonly source: Redis | (() => Promise<Redis>)) {
    if (typeof source !== 'function') this.#client = Promise.resolve(source)
  }

  client(): Promise<Redis> {
    return (this.#client ??= (this.source as () => Promise<Redis>)())
  }

  /** Whether there's a client: one given, or one made for a command. A store that has neither has nothing to close. */
  started(): boolean {
    return this.#client !== undefined
  }
}

const connectionOf = (redis: Redis | RedisConnection | (() => Promise<Redis>)): RedisConnection =>
  redis instanceof RedisConnection ? redis : new RedisConnection(redis)

/** Shared low-level redis primitives, parameterized only by the fully-computed key. No prefixing here on purpose:
 * RedisStore and RedisTaggedStore each compute their own keys and never rely on ioredis's `keyPrefix` client
 * option (which doesn't rewrite SCAN's MATCH pattern, making prefixed flush()/tag-namespace lookups unreliable). */
abstract class RedisPrimitives {
  protected readonly connection: RedisConnection

  protected constructor(redis: Redis | RedisConnection | (() => Promise<Redis>)) {
    this.connection = connectionOf(redis)
  }

  /** The client, made at the first command. */
  protected redis(): Promise<Redis> {
    return this.connection.client()
  }

  getConnection(): RedisConnection {
    return this.connection
  }

  protected async rawGet(key: string): Promise<unknown> {
    const raw = await (await this.redis()).get(key)
    return raw === null ? undefined : deserialize(raw)
  }

  protected async rawMany(keys: string[]): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {}
    const values = await (await this.redis()).mget(...keys)
    const result: Record<string, unknown> = {}
    keys.forEach((key, i) => {
      const raw = values[i]
      if (raw !== null && raw !== undefined) result[key] = deserialize(raw)
    })
    return result
  }

  protected async rawPut(key: string, value: unknown, ms?: number): Promise<boolean> {
    const redis = await this.redis()
    if (ms === undefined) await redis.set(key, serialize(roundTrip(value)))
    else await redis.set(key, serialize(roundTrip(value)), 'PX', Math.max(1, Math.round(ms)))
    return true
  }

  protected async rawAdd(key: string, value: unknown, ms?: number): Promise<boolean> {
    const redis = await this.redis()
    const result =
      ms === undefined
        ? await redis.set(key, serialize(roundTrip(value)), 'NX')
        : await redis.set(key, serialize(roundTrip(value)), 'PX', Math.max(1, Math.round(ms)), 'NX')
    return result === 'OK'
  }

  protected async rawIncrement(key: string, by: number): Promise<number> {
    return (await this.redis()).incrby(key, by)
  }

  /** PEXPIRE: 1 when the key exists (its value untouched), 0 when it doesn't. */
  protected async rawTouch(key: string, ms: number): Promise<boolean> {
    return (await (await this.redis()).pexpire(key, Math.max(1, Math.round(ms)))) === 1
  }

  protected async rawForget(key: string): Promise<boolean> {
    return (await (await this.redis()).del(key)) > 0
  }
}

export class RedisStore extends RedisPrimitives implements Store {
  constructor(
    redis: Redis | RedisConnection | (() => Promise<Redis>),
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

  touch(key: string, seconds: number): Promise<boolean> {
    return this.rawTouch(this.k(key), seconds * 1000)
  }

  forget(key: string): Promise<boolean> {
    return this.rawForget(this.k(key))
  }

  async flush(): Promise<boolean> {
    const redis = await this.redis()
    let cursor = '0'
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${this.keyPrefix}*`, 'COUNT', 200)
      cursor = next
      if (keys.length > 0) await redis.unlink(...keys)
    } while (cursor !== '0')
    return true
  }

  tags(names: string[]): RedisTaggedStore {
    return new RedisTaggedStore(this.connection, this.keyPrefix, names)
  }
}

/**
 * A namespaced view of the same redis database. Every tag has a version (a random id); the namespace is a hash
 * of the sorted tag=version pairs. flush() bumps every tag's version, orphaning previously-namespaced entries
 * (they aren't deleted — they expire on their own TTL) — this is Laravel's actual TagSet::reset() behaviour.
 */
export class RedisTaggedStore extends RedisPrimitives implements Store {
  constructor(
    redis: Redis | RedisConnection | (() => Promise<Redis>),
    private readonly keyPrefix: string,
    private readonly tagNames: string[],
  ) {
    super(redis)
  }

  private async tagVersion(name: string): Promise<string> {
    const key = `${this.keyPrefix}tag:${name}:version`
    const redis = await this.redis()
    const existing = await redis.get(key)
    if (existing !== null) return existing
    const version = randomUUID()
    const set = await redis.set(key, version, 'NX')
    return set === 'OK' ? version : ((await redis.get(key)) ?? version)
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

  async touch(key: string, seconds: number): Promise<boolean> {
    return this.rawTouch(await this.k(key), seconds * 1000)
  }

  async forget(key: string): Promise<boolean> {
    return this.rawForget(await this.k(key))
  }

  async flush(): Promise<boolean> {
    const redis = await this.redis()
    await Promise.all(this.tagNames.map((name) => redis.set(`${this.keyPrefix}tag:${name}:version`, randomUUID())))
    return true
  }
}
