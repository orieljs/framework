import { ConfigRepository, ViewFactory } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { Factory } from './Factory'
import { FileViewFinder } from './FileViewFinder'

/** Binds the ViewFactory (resources/views by default) and merges the `view` config, like Laravel's config/view.php. */
export class ViewServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom({ paths: [this.app.resourcePath('views')] }, 'view')
    this.app.singleton(ViewFactory, () => {
      const paths = this.app.make(ConfigRepository).get<string[]>('view.paths', [this.app.resourcePath('views')])
      return new Factory(new FileViewFinder(paths))
    })
  }
}
