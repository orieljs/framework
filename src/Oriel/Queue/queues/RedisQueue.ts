import type { Redis, RedisOptions } from 'ioredis'
import type { ConfigRepository, Container, QueueJob, QueuePayload } from '@orieljs/contracts'
import { importOptional } from '@orieljs/support'
import { RedisJob } from '../jobs/RedisJob'
import { encodePayload } from '../payload'
import { QueueBase } from './QueueBase'
import { CLEAR, MIGRATE_EXPIRED_JOBS, POP, PUSH, RELEASE, SIZE } from './redisScripts'

export interface RedisQueueOptions {
  queue?: string
  /** Seconds before a reserved job is handed out again (Laravel's retry_after, default 90). */
  retryAfter?: number
}

/**
 * Client config for the redis driver: a prebuilt client, a URL, or ioredis options (`host`, `port`, `password`,
 * `db`, …). Either inline on the queue connection or a `database.redis.<name>` entry (see resolveRedisConfig()).
 */
export interface RedisConnectionConfig {
  client?: Redis
  url?: string
  [option: string]: unknown
}

const QUEUE_KEYS = ['driver', 'connection', 'queue', 'retry_after', 'block_for', 'after_commit', 'client', 'url']

/**
 * An ioredis client. With a URL, the other options (such as `db`) apply where the URL doesn't set them. ioredis is an
 * optional package, imported here, when the connection is first used: without it, this throws MissingPackageError.
 * A prebuilt client imports nothing.
 */
export async function makeRedisClient(config: RedisConnectionConfig): Promise<Redis> {
  if (config.client) return config.client
  const { Redis } = await importOptional('ioredis', 'The redis queue connection', () => import('ioredis'))
  const options = Object.fromEntries(
    Object.entries(config).filter(([key, value]) => value !== undefined && !QUEUE_KEYS.includes(key)),
  ) as RedisOptions
  if (typeof config.url === 'string' && config.url !== '') return new Redis(config.url, options)
  return new Redis(options)
}

/**
 * The client config for a redis queue connection. An inline `client` or `url` wins; otherwise, as in Laravel, the
 * `database.redis.<connection ?? 'default'>` entry (merged by Database). The connection's own inline ioredis
 * options are used only when that entry doesn't exist.
 */
export function resolveRedisConfig(config: RedisConnectionConfig, appConfig: ConfigRepository): RedisConnectionConfig {
  if (config.client !== undefined || (typeof config.url === 'string' && config.url !== '')) return config
  const name = typeof config.connection === 'string' && config.connection !== '' ? config.connection : 'default'
  return appConfig.get<RedisConnectionConfig | undefined>(`database.redis.${name}`) ?? config
}

/** Laravel's RedisQueue: a list per queue plus `:delayed`/`:reserved` sorted sets, moved around with Lua. */
export class RedisQueue extends QueueBase {
  private client: Promise<Redis> | undefined
  private readonly retryAfter: number

  /** `connect` gives the client (or a promise of it), at the queue's first command. */
  constructor(
    container: Container,
    private readonly connect: () => Redis | Promise<Redis>,
    options: RedisQueueOptions = {},
  ) {
    super(container, options.queue ?? 'default')
    this.retryAfter = options.retryAfter ?? 90
  }

  redis(): Promise<Redis> {
    return (this.client ??= Promise.resolve().then(() => this.connect()))
  }

  /** The list key for a queue name: `queues:<name>`. */
  key(queue?: string): string {
    return `queues:${this.getQueue(queue)}`
  }

  async pushRaw(payload: QueuePayload, queue?: string, delaySeconds = 0): Promise<string> {
    const key = this.key(queue)
    const body = encodePayload({ ...payload, attempts: payload.attempts ?? 0 })
    const redis = await this.redis()
    if (delaySeconds > 0) await redis.zadd(`${key}:delayed`, this.now() + delaySeconds, body)
    else await redis.eval(PUSH, 2, key, `${key}:notify`, body)
    return payload.uuid
  }

  async pop(queue?: string): Promise<QueueJob | undefined> {
    const key = this.key(queue)
    const now = this.now()
    const redis = await this.redis()
    await redis.eval(MIGRATE_EXPIRED_JOBS, 3, `${key}:delayed`, key, `${key}:notify`, now)
    await redis.eval(MIGRATE_EXPIRED_JOBS, 3, `${key}:reserved`, key, `${key}:notify`, now)
    for (;;) {
      const [job, reserved] = (await redis.eval(POP, 3, key, `${key}:reserved`, `${key}:notify`, now + this.retryAfter)) as [
        string | null,
        string | null,
      ]
      if (!job || !reserved) return undefined
      try {
        return new RedisJob(this.jobContext(), this, job, reserved, this.getQueue(queue))
      } catch (error) {
        await this.failCorrupt(this.getQueue(queue), job, error)
        await redis.zrem(`${key}:reserved`, reserved)
      }
    }
  }

  async size(queue?: string): Promise<number> {
    const key = this.key(queue)
    return Number(await (await this.redis()).eval(SIZE, 3, key, `${key}:delayed`, `${key}:reserved`))
  }

  async clear(queue?: string): Promise<number> {
    const key = this.key(queue)
    return Number(await (await this.redis()).eval(CLEAR, 4, key, `${key}:delayed`, `${key}:reserved`, `${key}:notify`))
  }

  async deleteReserved(queue: string, job: RedisJob): Promise<void> {
    await (await this.redis()).zrem(`${this.key(queue)}:reserved`, job.getReservedJob())
  }

  async deleteAndRelease(queue: string, job: RedisJob, delaySeconds: number): Promise<void> {
    const key = this.key(queue)
    await (await this.redis()).eval(RELEASE, 2, `${key}:delayed`, `${key}:reserved`, job.getReservedJob(), this.now() + Math.max(0, delaySeconds))
  }

  override async disconnect(): Promise<void> {
    const pending = this.client
    this.client = undefined
    const client = await pending?.catch(() => undefined)
    if (client && client.status !== 'end') await client.quit()
  }

  /** Unix seconds, with milliseconds as the fraction (sorted-set scores). */
  private now(): number {
    return Date.now() / 1000
  }
}
