import type { CacheRepository, MaintenanceMode, MaintenanceModeData } from '@orieljs/contracts'

/** The cache key the state is kept under (Laravel's `illuminate:foundation:down`). */
export const MAINTENANCE_CACHE_KEY = 'oriel:foundation:down'

/**
 * Laravel's CacheBasedMaintenanceMode: the state in a cache store, so every server or Vercel instance on that store
 * sees `down` and `up`.
 */
export class CacheMaintenanceMode implements MaintenanceMode {
  constructor(private readonly store: () => CacheRepository) {}

  async activate(data: MaintenanceModeData): Promise<void> {
    await this.store().forever(MAINTENANCE_CACHE_KEY, data)
  }

  async deactivate(): Promise<void> {
    await this.store().forget(MAINTENANCE_CACHE_KEY)
  }

  async active(): Promise<boolean> {
    return this.store().has(MAINTENANCE_CACHE_KEY)
  }

  async data(): Promise<MaintenanceModeData | undefined> {
    return this.store().get<MaintenanceModeData>(MAINTENANCE_CACHE_KEY)
  }
}
