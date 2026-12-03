import { isAbsolute, join } from 'node:path'
import {
  ConfigRepository,
  ExceptionCallbacks,
  MiddlewareCallbacks,
  RoutingPaths,
  type Application as ApplicationContract,
  type ExceptionsConfigurator,
  type MiddlewareConfigurator,
  type ServiceProvider,
  type ServiceProviderClass,
} from '@orieljs/contracts'
import { loadConfiguration, loadEnvironment, Repository } from '@orieljs/config'
import type { Application } from './Application'
import { RenameClasses } from './Http/RenameClasses'

export interface RoutingOptions {
  /** One route file or several, loaded in order: web: ['routes/web.ts', 'routes/settings.ts', 'routes/auth.ts']. */
  web?: string | string[]
  api?: string | string[]
  console?: string
  /** A URI such as '/up', not a file. */
  health?: string
  apiPrefix?: string
}

type Lifecycle = (app: ApplicationContract) => void | Promise<void>

export class ApplicationBuilder {
  private readonly providers: Array<ServiceProvider | ServiceProviderClass> = []
  private readonly middleware: Array<(middleware: MiddlewareConfigurator) => void> = []
  private readonly exceptions: Array<(exceptions: ExceptionsConfigurator) => void> = []
  private routing: RoutingPaths | undefined

  constructor(private readonly app: Application) {}

  withProviders(providers: Array<ServiceProvider | ServiceProviderClass> = []): this {
    this.providers.push(...providers)
    return this
  }

  withRouting(options: RoutingOptions): this {
    const abs = (p: string) => (isAbsolute(p) ? p : join(this.app.basePath(), p))
    const each = (p: string | string[]) => (Array.isArray(p) ? p.map(abs) : abs(p))
    const paths: RoutingPaths = { apiPrefix: options.apiPrefix ?? 'api' }
    if (options.web !== undefined) paths.web = each(options.web)
    if (options.api !== undefined) paths.api = each(options.api)
    if (options.console !== undefined) paths.console = abs(options.console)
    if (options.health !== undefined) paths.health = options.health
    this.routing = paths
    return this
  }

  withMiddleware(callback: (middleware: MiddlewareConfigurator) => void): this {
    this.middleware.push(callback)
    return this
  }

  withExceptions(callback: (exceptions: ExceptionsConfigurator) => void): this {
    this.exceptions.push(callback)
    return this
  }

  booting(callback: Lifecycle): this {
    this.app.booting(callback)
    return this
  }

  booted(callback: Lifecycle): this {
    this.app.booted(callback)
    return this
  }

  async create(): Promise<Application> {
    loadEnvironment(this.app.basePath())
    this.app.instance(ConfigRepository, new Repository(await loadConfiguration(this.app.configPath())))
    if (this.routing) this.app.instance(RoutingPaths, this.routing)
    // Outermost, so it sees every page as it leaves: the classes of a scrambled build renamed.
    const prependRenameClasses = (m: MiddlewareConfigurator) => void m.prepend(RenameClasses)
    // Last too, so a middleware the app prepends still runs inside it; only if the app didn't remove it.
    const keepRenameClassesFirst = (m: MiddlewareConfigurator) => {
      if (m.getGlobalMiddleware().includes(RenameClasses)) m.remove(RenameClasses).prepend(RenameClasses)
    }
    const middleware = [prependRenameClasses, ...this.middleware, keepRenameClassesFirst]
    this.app.instance(MiddlewareCallbacks, middleware as Array<(configurator: unknown) => void>)
    this.app.instance(ExceptionCallbacks, this.exceptions)
    for (const provider of this.providers) await this.app.register(provider)
    return this.app
  }
}
