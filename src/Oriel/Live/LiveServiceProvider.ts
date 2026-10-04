import { ConfigRepository, ConsoleKernel, HttpRequest, LiveManager, Router } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { ServiceProvider } from '@orieljs/support'
import { registerLiveCommands } from './commands'
import { isComponentClass } from './Component'
import { LiveComponentManager } from './LiveComponentManager'
import { discover } from './naming'

/** The URI the client runtime posts updates to. */
export const UPDATE_URI = '/oriel/live/update'

/**
 * Binds the LiveManager, merges the `live` config, registers POST /oriel/live/update (named `live.update`, in the `web`
 * group: sessions and CSRF apply), the make:live command, and the components under app/Live.
 */
export class LiveServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom({ class_path: this.app.appPath('Live'), layout: 'components.layouts.app' }, 'live')
    this.app.singleton(LiveComponentManager, () => new LiveComponentManager(this.app))
    this.app.singleton(LiveManager, (container) => container.make(LiveComponentManager))
  }

  override async boot(): Promise<void> {
    const manager = this.app.make(LiveComponentManager)
    if (this.app.bound(Router)) {
      this.app
        .make(Router)
        .post(UPDATE_URI, () => manager.handle(inject(HttpRequest)))
        .middleware('web')
        .name('live.update')
    }
    if (this.app.bound(ConsoleKernel)) registerLiveCommands(this.app.make(ConsoleKernel), this.app)
    const directory = this.app.make(ConfigRepository).get<string>('live.class_path', this.app.appPath('Live'))
    for (const [name, exported] of await this.app.run(() => discover(directory))) {
      if (isComponentClass(exported)) manager.register(exported, name)
    }
  }
}
