import { token, type Container } from './Container'
import type { HttpRequest, HttpResponse, RequestSource } from './Http'

export interface ServiceProvider {
  /** Bind things into the container. Synchronous. Don't resolve other services here. */
  register?(): void
  /** Runs after every provider is registered. May be async (e.g. importing route files). */
  boot?(): void | Promise<void>
}
export type ServiceProviderClass = new (app: Application) => ServiceProvider

export interface Application extends Container {
  readonly version: string
  basePath(path?: string): string
  appPath(path?: string): string
  bootstrapPath(path?: string): string
  configPath(path?: string): string
  databasePath(path?: string): string
  publicPath(path?: string): string
  resourcePath(path?: string): string
  storagePath(path?: string): string
  /** With no args returns the environment name. With args returns whether it matches any of them. */
  environment(): string
  environment(...environments: string[]): boolean
  isProduction(): boolean
  isLocal(): boolean
  runningInConsole(): boolean
  /** Mark the app as running in the console (the CLI entry point calls this). Defaults to true. */
  setRunningInConsole(value?: boolean): void
  runningUnitTests(): boolean
  /** Registers the provider. If the app is already booted, the provider is booted immediately. */
  register(provider: ServiceProvider | ServiceProviderClass): Promise<ServiceProvider>
  getProviders(): ServiceProvider[]
  boot(): Promise<void>
  isBooted(): boolean
  booting(callback: (app: Application) => void | Promise<void>): void
  booted(callback: (app: Application) => void | Promise<void>): void
  /** Handle one HTTP request in a fresh request scope via the bound HttpKernel. */
  handle(request: Request): Promise<Response>
  /** handle() for a request source (the Node server's): Oriel's response, no web objects made. */
  handleSource(source: RequestSource): Promise<HttpResponse>
  /** Register a callback that terminate() runs, in registration order. */
  terminating(callback: () => void | Promise<void>): void
  terminate(): Promise<void>
  /**
   * Register a callback that shutdown() runs once, before the process exits: close pools and clients, write out
   * files. terminating() callbacks run after every request; these run once, at the end.
   */
  onShutdown(callback: () => void | Promise<void>): void
  /** Runs the shutdown callbacks once, newest first; a failing one is printed and the rest still run. Never rejects. */
  shutdown(): Promise<void>
  /** The maintenance mode driver `app.maintenance.driver` names (Laravel's maintenanceMode()). */
  maintenanceMode(): MaintenanceMode
  /** Whether `oriel down` put the app in maintenance mode; false without a driver bound. */
  isDownForMaintenance(): Promise<boolean>
}

/** What `oriel down` stores, as Laravel's storage/framework/down. */
export interface MaintenanceModeData {
  status: number
  secret?: string
  redirect?: string
  retry?: number
  refresh?: number
  /** The page to send while down (`--render`), rendered when the app went down. */
  template?: string
}

/** Laravel's MaintenanceMode: where `down` keeps its state, a file or a cache store. */
export interface MaintenanceMode {
  activate(data: MaintenanceModeData): Promise<void>
  deactivate(): Promise<void>
  active(): Promise<boolean>
  data(): Promise<MaintenanceModeData | undefined>
}
export const MaintenanceMode = token<MaintenanceMode>('Foundation.MaintenanceMode')
export const Application = token<Application>('Foundation.Application')

export interface ExceptionHandler {
  report(error: unknown): Promise<void>
  shouldReport(error: unknown): boolean
  /** `request` is the scoped HttpRequest (Contracts/Http) when available, else the raw Request. */
  render(request: unknown, error: unknown): Promise<HttpResponse>
}
export const ExceptionHandler = token<ExceptionHandler>('Foundation.ExceptionHandler')

/** Paths passed to Application.configure().withRouting(). Routing (Wave 1) loads them. */
export interface RoutingPaths {
  /** One route file or several, loaded in order (Laravel's `withRouting(web: [...])`). */
  web?: string | string[]
  api?: string | string[]
  console?: string
  health?: string
  apiPrefix: string
}
export const RoutingPaths = token<RoutingPaths>('Foundation.RoutingPaths')

/** The object passed to Application.configure().withExceptions(e => …), like Laravel's Exceptions class. */
export interface ExceptionsConfigurator {
  /** Custom reporting. Return false to stop the default logging. */
  report(callback: (error: unknown) => void | boolean | Promise<void | boolean>): this
  /** Custom rendering. Return undefined to fall through to the default rendering. */
  render(
    callback: (error: unknown, request: unknown) => Response | HttpResponse | undefined | Promise<Response | HttpResponse | undefined>,
  ): this
  /** Never report errors of these classes. */
  dontReport(...classes: Array<abstract new (...args: never[]) => Error>): this
  /** Render errors as JSON when the callback returns true, whatever the Accept header. */
  shouldRenderJsonWhen(callback: (request: HttpRequest, error: unknown) => boolean): this
}

/** Callbacks collected by withMiddleware()/withExceptions(); invoked by Http / the exception handler (Wave 1). */
export type ConfigCallbacks<T> = Array<(configurator: T) => void>
/** Typed as unknown here because MiddlewareConfigurator lives in Contracts/Http; Http casts on use. */
export const MiddlewareCallbacks = token<ConfigCallbacks<unknown>>('Foundation.MiddlewareCallbacks')
export const ExceptionCallbacks = token<ConfigCallbacks<ExceptionsConfigurator>>('Foundation.ExceptionCallbacks')

/**
 * The class names of a scrambled production build (`bootstrap/cache/classes.json`, written by `@orieljs/vite`'s
 * `obfuscate` option): `html()` renames the classes in HTML as the build renamed them in its CSS, and returns the
 * HTML as it was when there is no such build, while the Vite dev server runs, or while the app runs its tests.
 */
export interface ClassNames {
  /** Whether there's a map to apply now: a scrambled build, and no dev server. */
  readonly active: boolean
  html(html: string): string
}
export const ClassNames = token<ClassNames>('Foundation.ClassNames')
