import { CacheManager as CacheManagerToken, ConfigRepository, ConsoleKernel, RateLimiter } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { CacheManager } from './CacheManager'
import { registerCacheCommands } from './commands'
import { CacheRateLimiter } from './RateLimiter'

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
    // At the end of the process: quit the redis clients the stores opened (never builds a manager to do it).
    this.app.onShutdown(async () => {
      if (!this.app.resolved(CacheManagerToken)) return
      await (this.app.make(CacheManagerToken) as { disconnectAll?(): Promise<void> }).disconnectAll?.()
    })
    // Laravel: the store named by cache.limiter, else the default store.
    this.app.singleton(RateLimiter, (container) => {
      return new CacheRateLimiter(() => {
        const name = container.make(ConfigRepository).get<string | undefined>('cache.limiter', undefined)
        return container.make(CacheManagerToken).store(name === undefined || name === '' ? undefined : name)
      })
    })
  }

  override boot(): void {
    if (this.app.bound(ConsoleKernel)) registerCacheCommands(this.app.make(ConsoleKernel), this.app)
  }
}
