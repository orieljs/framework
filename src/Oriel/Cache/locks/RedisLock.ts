import { setTimeout as sleep } from 'node:timers/promises'
import type { Lock } from '@orieljs/contracts'
import type { Redis } from 'ioredis'
import { Str } from '@orieljs/support'
import { LockTimeoutError } from '../errors'
import { RedisConnection } from '../stores/RedisStore'

const RELEASE_SCRIPT = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end'

/** SET key value [PX ms] NX to acquire; a Lua script to release only if we still own it (compare-and-delete). */
export class RedisLock implements Lock {
  private readonly ownerValue: string
  private readonly connection: RedisConnection

  /** `redis` is a client, or a store's connection (whose client is made at first use). */
  constructor(
    redis: Redis | RedisConnection,
    private readonly name: string,
    private readonly seconds: number | undefined,
    owner?: string,
    private readonly pollMs = 50,
  ) {
    this.ownerValue = owner ?? Str.random(20)
    this.connection = redis instanceof RedisConnection ? redis : new RedisConnection(redis)
  }

  owner(): string {
    return this.ownerValue
  }

  async get<T = boolean>(callback?: () => T | Promise<T>): Promise<T | false> {
    const acquired = await this.acquire()
    if (!acquired) return false
    if (!callback) return true as T
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async block<T = boolean>(seconds: number, callback?: () => T | Promise<T>): Promise<T | true> {
    const deadline = Date.now() + seconds * 1000
    for (;;) {
      if (await this.acquire()) break
      if (Date.now() >= deadline) throw new LockTimeoutError(this.name)
      await sleep(this.pollMs)
    }
    if (!callback) return true
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async release(): Promise<boolean> {
    const result = await (await this.connection.client()).eval(RELEASE_SCRIPT, 1, this.name, this.ownerValue)
    return result === 1
  }

  async forceRelease(): Promise<void> {
    await (await this.connection.client()).del(this.name)
  }

  private async acquire(): Promise<boolean> {
    const redis = await this.connection.client()
    const result =
      this.seconds === undefined
        ? await redis.set(this.name, this.ownerValue, 'NX')
        : await redis.set(this.name, this.ownerValue, 'PX', Math.max(1, Math.round(this.seconds * 1000)), 'NX')
    return result === 'OK'
  }
}
