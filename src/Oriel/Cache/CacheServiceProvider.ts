import { CacheManager as CacheManagerToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { CacheManager } from './CacheManager'

export class CacheServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(
      {
        default: 'database',
        prefix: '',
        stores: {
          array: { driver: 'array' },
          memory: { driver: 'memory' },
          file: { driver: 'file', path: this.app.storagePath('framework/cache/data') },
          database: { driver: 'database', table: 'cache', lockTable: 'cache_locks' },
          // Resolved from `database.redis.cache` (its own db), not `default`: flush() scans every key under the
          // prefix, so sharing a db with Queue or Session would wipe their keys too.
          redis: { driver: 'redis', connection: 'cache' },
        },
      },
      'cache',
    )
    this.app.singleton(CacheManagerToken, (container) => new CacheManager(container))
  }
}
