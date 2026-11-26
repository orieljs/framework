import type { Redis } from 'ioredis'
import {
  ConfigRepository,
  CookieJar,
  DatabaseManager,
  Encrypter,
  HttpRequest,
  type Container,
  type SessionHandler,
} from '@orieljs/contracts'
import { importOptional } from '@orieljs/support'
import { ArraySessionHandler } from './handlers/ArraySessionHandler'
import { CookieSessionHandler } from './handlers/CookieSessionHandler'
import { DatabaseSessionHandler } from './handlers/DatabaseSessionHandler'
import { FileSessionHandler } from './handlers/FileSessionHandler'
import { RedisSessionHandler } from './handlers/RedisSessionHandler'
import { Store } from './Store'

/** config/session.ts (Laravel 11's keys). */
export interface SessionConfig {
  driver?: string | null
  lifetime?: number
  expire_on_close?: boolean
  encrypt?: boolean
  files?: string
  connection?: string | null
  table?: string
  lottery?: [number, number]
  cookie?: string
  path?: string
  domain?: string | null
  secure?: boolean | null
  http_only?: boolean
  same_site?: 'lax' | 'strict' | 'none' | null
  /** Whether the database driver stores each session's IP address and browser. */
  client_details?: boolean
}

/** Builds a handler for a custom driver. Called once per Store (per request scope). */
export type SessionHandlerFactory = (container: Container, config: SessionConfig) => SessionHandler

/** An entry of config('database.redis'). */
export interface RedisConnectionConfig {
  url?: string
  host?: string
  port?: number
  password?: string
  username?: string
  db?: number
  lazyConnect?: boolean
}

/**
 * An ioredis client from a `database.redis.<name>` entry: its url, else host/port/password/db, else localhost. ioredis
 * is an optional package, imported here, when the redis driver first reads a session: without it, this throws
 * MissingPackageError.
 */
export async function makeRedisClient(config: RedisConnectionConfig = {}): Promise<Redis> {
  const { Redis } = await importOptional('ioredis', 'The redis session driver', () => import('ioredis'))
  const options: Record<string, unknown> = {}
  for (const key of ['host', 'port', 'password', 'username', 'db', 'lazyConnect'] as const) if (config[key] !== undefined) options[key] = config[key]
  return typeof config.url === 'string' && config.url !== '' ? new Redis(config.url, options) : new Redis(options)
}

/**
 * Laravel's SessionManager. A root singleton: it keeps the handlers that may be shared between requests (array,
 * file, redis) and builds a new Store for each request scope (database and cookie handlers are per Store).
 */
export class SessionManager {
  readonly #custom = new Map<string, SessionHandlerFactory>()
  readonly #shared = new Map<string, SessionHandler>()
  #redis: Promise<Redis> | undefined

  constructor(private readonly app: Container) {}

  getSessionConfig(): SessionConfig {
    return this.app.make(ConfigRepository).get<SessionConfig>('session', {})
  }

  getDefaultDriver(): string | undefined {
    return this.getSessionConfig().driver ?? undefined
  }

  /** Register a custom driver: Session.extend('mongo', (container, config) => new MongoHandler(...)). */
  extend(driver: string, factory: SessionHandlerFactory): this {
    this.#custom.set(driver, factory)
    return this
  }

  /** A new Store for `container` (the request or job scope). */
  build(container: Container, driver?: string): Store {
    const config = this.getSessionConfig()
    const handler = this.handler(driver ?? config.driver ?? 'array', container)
    const encrypter = config.encrypt === true ? container.make(Encrypter) : undefined
    return new Store(config.cookie ?? 'oriel_session', handler, undefined, encrypter)
  }

  handler(driver: string, container: Container): SessionHandler {
    const config = this.getSessionConfig()
    const lifetime = config.lifetime ?? 120
    const custom = this.#custom.get(driver)
    if (custom !== undefined) return custom(container, config)
    switch (driver) {
      case 'array':
        return this.#share('array', () => new ArraySessionHandler(lifetime))
      case 'file':
        return this.#share('file', () => new FileSessionHandler(config.files ?? 'storage/framework/sessions', lifetime))
      case 'redis':
        return this.#share('redis', () => new RedisSessionHandler(() => this.redis(), lifetime))
      case 'database':
        return new DatabaseSessionHandler(
          () => container.make(DatabaseManager).connection(config.connection ?? undefined),
          config.table ?? 'sessions',
          lifetime,
          () => container,
          undefined,
          { clientDetails: config.client_details === true },
        )
      case 'cookie':
        return new CookieSessionHandler(
          () => container.make(CookieJar),
          () => (container.bound(HttpRequest) ? container.make(HttpRequest) : undefined),
          lifetime,
          config.expire_on_close === true,
        )
      default:
        throw new Error(`Driver [${driver}] not supported.`)
    }
  }

  /**
   * The redis client for config('session.connection') (an entry of config('database.redis'), default 'default'), made
   * the first time it's asked for.
   */
  redis(): Promise<Redis> {
    if (this.#redis === undefined) {
      const name = this.getSessionConfig().connection ?? 'default'
      this.#redis = makeRedisClient(this.app.make(ConfigRepository).get<RedisConnectionConfig>(`database.redis.${name}`, {}))
    }
    return this.#redis
  }

  /** Closes the redis connection, if one was opened. */
  async disconnect(): Promise<void> {
    const pending = this.#redis
    this.#redis = undefined
    await (await pending?.catch(() => undefined))?.quit()
  }

  #share(driver: string, make: () => SessionHandler): SessionHandler {
    let handler = this.#shared.get(driver)
    if (handler === undefined) {
      handler = make()
      this.#shared.set(driver, handler)
    }
    return handler
  }
}
