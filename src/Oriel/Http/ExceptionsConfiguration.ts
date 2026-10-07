import { ExceptionCallbacks, type Application, type ExceptionsConfigurator, type HttpRequest } from '@orieljs/contracts'
import type { ErrorClass, ErrorHandler, RenderCallback, ReportCallback } from './ErrorHandler'

/** The `e` in withExceptions((e) => …). */
export class ExceptionsConfiguration implements ExceptionsConfigurator {
  constructor(private readonly handler: ErrorHandler) {}

  report(callback: ReportCallback): this {
    this.handler.reportUsing(callback)
    return this
  }

  render(callback: RenderCallback): this {
    this.handler.renderUsing(callback)
    return this
  }

  dontReport(...classes: ErrorClass[]): this {
    this.handler.ignore(...classes)
    return this
  }

  /** shouldRenderJsonWhen((request) => request.is('api/*')): JSON errors for those requests, whatever they accept. */
  shouldRenderJsonWhen(callback: (request: HttpRequest, error: unknown) => boolean): this {
    this.handler.shouldRenderJsonWhen(callback)
    return this
  }
}

/** Runs the withExceptions() callbacks against a handler (the provider does this when the handler is built). */
export function applyExceptionCallbacks(app: Application, handler: ErrorHandler): void {
  if (!app.bound(ExceptionCallbacks)) return
  const configurator = new ExceptionsConfiguration(handler)
  for (const callback of app.make(ExceptionCallbacks)) callback(configurator)
}
