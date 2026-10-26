import { Router, RoutingPaths, UrlGenerator } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { BaseRouter } from './BaseRouter'
import { BaseUrlGenerator } from './BaseUrlGenerator'
import { RoutingError } from './errors'
import { diagnoseHealth } from './health'
import { loadRoutesFrom } from './routeFiles'
import { ThrottleRequests } from './ThrottleRequests'
import { SetCacheHeaders } from './SetCacheHeaders'
import { ValidateSignature } from './ValidateSignature'

/**
 * Binds the Router and the UrlGenerator, registers the `signed` and `throttle` middleware, and once the app has booted
 * loads the files given to withRouting(): the health URI (which dispatches DiagnosingHealth), then the web files in the
 * `web` middleware group, then the api files under the api prefix in the `api` group (Laravel's
 * ApplicationBuilder::withRouting).
 */
export class RoutingServiceProvider extends ServiceProvider {
  override register(): void {
    this.app.singleton(Router, () => new BaseRouter(this.app))
    this.app.singleton(UrlGenerator, () => {
      const router = this.app.make(Router)
      if (!(router instanceof BaseRouter)) {
        throw new RoutingError('The UrlGenerator needs the BaseRouter: the bound Router was replaced by another implementation.')
      }
      return new BaseUrlGenerator(router, this.app)
    })
  }

  /**
   * The files load in a booted() callback, after every provider's boot() (Laravel's withRouting does the same), so
   * what the app's own providers set up at boot (Route.pattern/bind/model, gates, shared view data) is in place
   * when the route files run.
   */
  override boot(): void {
    this.app
      .make(Router)
      .aliasMiddleware('signed', ValidateSignature)
      .aliasMiddleware('throttle', ThrottleRequests)
      .aliasMiddleware('cache.headers', SetCacheHeaders)
    this.app.booted(async () => {
      if (!this.app.bound(RoutingPaths)) return
      const { web, api, health, apiPrefix } = this.app.make(RoutingPaths)
      const router = this.app.make(Router)
      if (health !== undefined) router.get(health, () => diagnoseHealth(this.app))
      if (web !== undefined) await router.middleware('web').group(() => this.#load(router, web))
      if (api !== undefined) await router.prefix(apiPrefix).middleware('api').group(() => this.#load(router, api))
    })
  }

  /** One file or several, in order: each is imported afresh for this application (a nested import is not). */
  async #load(router: Router, files: string | string[]): Promise<void> {
    for (const file of [files].flat()) await loadRoutesFrom(this.app, router, file)
  }
}
