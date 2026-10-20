import { ConsoleKernel, InertiaFactory, InertiaSsrGateway, Router } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { DEFAULT_EXCEPT_ROUTES, registerInertiaCommands } from './commands'
import { EncryptHistory } from './EncryptHistory'
import { HandlePrecognitiveRequests } from './HandlePrecognitiveRequests'
import { ResponseFactory } from './ResponseFactory'
import { HttpGateway } from './ssr/HttpGateway'

/**
 * Binds the Inertia factory (one root factory, plus a scoped child per request), the SSR gateway and the
 * `inertia.encrypt` and `precognitive` middleware aliases, merges config/inertia defaults and registers the inertia:*
 * commands.
 */
export class InertiaServiceProvider extends ServiceProvider {
  override register(): void {
    // inertia-laravel's config/inertia.php (env() lives in the app's config file, not here).
    this.mergeConfigFrom(
      {
        ssr: {
          enabled: true,
          runtime: 'node',
          url: 'http://127.0.0.1:13714',
          hot_url: null,
          timeout: null,
          ensure_bundle_exists: true,
          bundle: null,
          throw_on_error: false,
        },
        pages: {
          ensure_pages_exist: false,
          paths: [this.app.resourcePath('js/pages')],
          extensions: ['js', 'jsx', 'svelte', 'ts', 'tsx', 'vue', 'component.ts'],
        },
        testing: { ensure_pages_exist: true },
        expose_shared_prop_keys: true,
        store_previous_url: false,
        history: { encrypt: false },
        // live.* (Live's update endpoint) stays out of the browser's route table; the server's route names keep it.
        types: { pages: 'resources/js/oriel/pages.d.ts', routes: 'resources/js/oriel/routes.ts', server_routes: 'types/routes.d.ts', except_routes: [...DEFAULT_EXCEPT_ROUTES] },
      },
      'inertia',
    )
    this.app.singleton(ResponseFactory, () => new ResponseFactory(this.app))
    this.app.scoped(InertiaFactory, (container) => container.make(ResponseFactory).forRequest())
    this.app.singleton(HttpGateway, () => new HttpGateway(this.app))
    this.app.singleton(InertiaSsrGateway, (container) => container.make(HttpGateway))
  }

  override boot(): void {
    if (this.app.bound(Router)) this.app.make(Router).aliasMiddleware('inertia.encrypt', EncryptHistory).aliasMiddleware('precognitive', HandlePrecognitiveRequests)
    if (this.app.bound(ConsoleKernel)) registerInertiaCommands(this.app.make(ConsoleKernel), this.app, this.app.make(HttpGateway))
  }
}
