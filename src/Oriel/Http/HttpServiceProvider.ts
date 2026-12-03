import { CacheManager, ConfigRepository, ConsoleKernel, ExceptionHandler, HttpKernel, MaintenanceMode, Redirector, ResponseFactory, Router } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { registerHttpCommands } from './commands'
import { ErrorHandler } from './ErrorHandler'
import { applyExceptionCallbacks } from './ExceptionsConfiguration'
import { HttpRedirector } from './HttpRedirector'
import { HttpResponseFactory } from './HttpResponseFactory'
import { Kernel } from './Kernel'
import { applyMiddlewareCallbacks } from './MiddlewareConfiguration'
import { ConvertEmptyStringsToNull } from './middleware/ConvertEmptyStringsToNull'
import { CORS_DEFAULTS, HandleCors } from './middleware/HandleCors'
import { PreventRequestsDuringMaintenance } from './middleware/PreventRequestsDuringMaintenance'
import { TrimStrings } from './middleware/TrimStrings'
import { TrustHosts } from './middleware/TrustHosts'
import { HttpServerError } from './errors'
import { CacheMaintenanceMode } from './maintenance/CacheMaintenanceMode'
import { FileMaintenanceMode } from './maintenance/FileMaintenanceMode'
import { registerMaintenanceCommands } from './maintenance/commands'

/**
 * Binds the HTTP kernel (replacing any kernel bound before), the exception
 * handler, the response factory and the redirector, and merges the `http` config defaults.
 *
 * The HttpRequest is deliberately NOT bound on the application: the kernel creates one per request and puts it in
 * the request scope with scope.instance(). A root `scoped()` binding would make bound(HttpRequest) true everywhere,
 * and that check is how the URL generator, the redirects and the helpers know they are inside a request.
 */
export class HttpServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(
      {
        trusted_proxies: [],
        max_body_size: 8 * 1024 * 1024,
        max_json_depth: 512,
        csrf_except: [],
        redirect_guests_to: undefined,
        redirect_users_to: undefined,
      },
      'http',
    )
    this.mergeConfigFrom({ ...CORS_DEFAULTS }, 'cors')
    // Oriel's global middleware keep nothing per request (they read the request's container as they run): one each.
    for (const middleware of [HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull, TrustHosts]) {
      this.app.singleton(middleware)
    }
    this.app.singleton(HttpKernel, () => new Kernel(this.app))
    this.app.singleton(ExceptionHandler, () => {
      const handler = new ErrorHandler(this.app)
      applyExceptionCallbacks(this.app, handler)
      return handler
    })
    this.app.singleton(MaintenanceMode, () => this.maintenanceMode())
    this.app.singleton(ResponseFactory, () => new HttpResponseFactory())
    this.app.singleton(Redirector, () => new HttpRedirector())
  }

  override boot(): void {
    // After every provider's boot(), so web({ remove }) and alias() overrides see the components' defaults.
    this.app.booted(() => {
      const kernel = this.app.make(HttpKernel)
      if (kernel instanceof Kernel && this.app.bound(Router)) applyMiddlewareCallbacks(this.app, kernel)
    })
    if (this.app.bound(ConsoleKernel)) {
      registerHttpCommands(this.app.make(ConsoleKernel), this.app)
      registerMaintenanceCommands(this.app.make(ConsoleKernel), this.app)
    }
  }

  /** config('app.maintenance'): `file` (storage/framework/down, the default) or `cache` (a store every server shares). */
  protected maintenanceMode(): MaintenanceMode {
    const config = this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository) : undefined
    const settings = config?.get<{ driver?: string; store?: string }>('app.maintenance', {}) ?? {}
    const driver = settings.driver ?? 'file'
    // In production each server process reads storage/framework/down at most once a second.
    if (driver === 'file') return new FileMaintenanceMode(this.app.storagePath('framework/down'), { recheckAfter: this.app.isProduction() ? 1000 : 0 })
    if (driver === 'cache') {
      return new CacheMaintenanceMode(() => {
        const cache = this.app.make(CacheManager)
        return settings.store === undefined || settings.store === '' ? cache.store() : cache.store(settings.store)
      })
    }
    throw new HttpServerError(`Unsupported maintenance mode driver [${driver}]: use "file" or "cache".`)
  }
}
