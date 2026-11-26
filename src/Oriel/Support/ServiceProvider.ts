import { ConfigRepository, type Application, type ServiceProvider as ServiceProviderContract } from '@orieljs/contracts'
import { withoutProcessWideWarnings } from './processWide'

export abstract class ServiceProvider implements ServiceProviderContract {
  constructor(protected readonly app: Application) {}

  register(): void {}

  boot(): void | Promise<void> {}

  /** Package defaults under `key`; values the app already set win (shallow merge, like Laravel). */
  protected mergeConfigFrom(defaults: Record<string, unknown>, key: string): void {
    const config = this.app.make(ConfigRepository)
    withoutProcessWideWarnings(() => config.set(key, { ...defaults, ...config.get<Record<string, unknown>>(key, {}) }))
  }
}
