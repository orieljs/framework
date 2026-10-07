import { ConsoleKernel, ExceptionHandler, HttpKernel, Redirector, ResponseFactory, Router } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { registerHttpCommands } from './commands'
import { ErrorHandler } from './ErrorHandler'
import { applyExceptionCallbacks } from './ExceptionsConfiguration'
import { HttpRedirector } from './HttpRedirector'
import { HttpResponseFactory } from './HttpResponseFactory'
import { Kernel } from './Kernel'
import { applyMiddlewareCallbacks } from './MiddlewareConfiguration'

/**
 * Binds the HTTP kernel (replacing any kernel bound before, such as Foundation's ClosureKernel), the exception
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
    this.app.singleton(HttpKernel, () => new Kernel(this.app))
    this.app.singleton(ExceptionHandler, () => {
      const handler = new ErrorHandler(this.app)
      applyExceptionCallbacks(this.app, handler)
      return handler
    })
    this.app.singleton(ResponseFactory, () => new HttpResponseFactory())
    this.app.singleton(Redirector, () => new HttpRedirector())
  }

  override boot(): void {
    // After every provider's boot(), so web({ remove }) and alias() overrides see the components' defaults.
    this.app.booted(() => {
      const kernel = this.app.make(HttpKernel)
      if (kernel instanceof Kernel && this.app.bound(Router)) applyMiddlewareCallbacks(this.app, kernel)
    })
    if (this.app.bound(ConsoleKernel)) registerHttpCommands(this.app.make(ConsoleKernel), this.app)
  }
}
