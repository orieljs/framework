import type { CacheRepository } from '@orieljs/contracts'
import type Redis from 'ioredis'
import { RedisLock } from '../locks/RedisLock'
import { Repository } from '../Repository'
import { RedisStore } from './RedisStore'

/** Each client's QUIT, from the first store that sends it until the connection has closed. */
const quitting = new WeakMap<Redis, Promise<void>>()

/** The only Repository subclass: the only store where tags() doesn't throw. */
export class RedisRepository extends Repository {
  constructor(
    private readonly redisStore: RedisStore,
    private readonly redis: Redis,
  ) {
    // Lock keys carry the store's prefix, like every cache key (and like Laravel's RedisStore::lock()).
    super(redisStore, (_store, name, seconds, owner) => new RedisLock(redis, redisStore.getPrefix() + name, seconds, owner))
  }

  /**
   * Closes the redis client (CacheManager.disconnectAll() at shutdown): a connected one with QUIT, one that never
   * connected or is reconnecting without waiting; one already closed is left alone. A client two stores share is quit
   * once: QUIT resolves on the server's reply, but the client reads 'ready' until its socket closes, so the second
   * store waits on the first one's QUIT instead of sending another (which would fail with "Connection is closed.").
   */
  async disconnect(): Promise<void> {
    const redis = this.redis
    const pending = quitting.get(redis)
    if (pending) return pending
    if (redis.status === 'end') return
    if (redis.status !== 'ready') return redis.disconnect()
    const quit = redis.quit().then(() => undefined)
    quitting.set(redis, quit)
    // Forgotten once closed, so a client connected again later is quit again.
    redis.once('end', () => quitting.delete(redis))
    return quit
  }

  override tags(names: string | string[]): CacheRepository {
    const list = Array.isArray(names) ? names : [names]
    const taggedStore = this.redisStore.tags(list)
    // Tagged locks use the same base prefix: tags namespace entries, not locks.
    const prefix = this.redisStore.getPrefix()
    return new Repository(taggedStore, (_store, name, seconds, owner) => new RedisLock(this.redis, prefix + name, seconds, owner))
  }
}
