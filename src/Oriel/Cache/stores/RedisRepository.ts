import type { CacheRepository } from '@orieljs/contracts'
import type Redis from 'ioredis'
import { RedisLock } from '../locks/RedisLock'
import { Repository } from '../Repository'
import { RedisStore } from './RedisStore'

/** The only Repository subclass: the only store where tags() doesn't throw. */
export class RedisRepository extends Repository {
  constructor(
    private readonly redisStore: RedisStore,
    private readonly redis: Redis,
  ) {
    // Lock keys carry the store's prefix, like every cache key (and like Laravel's RedisStore::lock()).
    super(redisStore, (_store, name, seconds, owner) => new RedisLock(redis, redisStore.getPrefix() + name, seconds, owner))
  }

  override tags(names: string | string[]): CacheRepository {
    const list = Array.isArray(names) ? names : [names]
    const taggedStore = this.redisStore.tags(list)
    // Tagged locks use the same base prefix: tags namespace entries, not locks.
    const prefix = this.redisStore.getPrefix()
    return new Repository(taggedStore, (_store, name, seconds, owner) => new RedisLock(this.redis, prefix + name, seconds, owner))
  }
}
