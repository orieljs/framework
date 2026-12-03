import {
  ConfigRepository,
  MiddlewareCallbacks,
  Router,
  type Application,
  type HttpRequest,
  type MiddlewareClass,
  type MiddlewareConfigurator,
  type MiddlewareReference,
} from '@orieljs/contracts'
import type { Kernel } from './Kernel'
import { ConvertEmptyStringsToNull } from './middleware/ConvertEmptyStringsToNull'
import { HandleCors } from './middleware/HandleCors'
import { PreventRequestsDuringMaintenance } from './middleware/PreventRequestsDuringMaintenance'
import { TrimStrings } from './middleware/TrimStrings'
import { TrustHosts, type TrustHostsOptions } from './middleware/TrustHosts'

/** The kernel's own global middleware: TrustHosts goes before the first of them. */
const FRAMEWORK_GLOBALS: MiddlewareClass[] = [HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull]

interface GroupOptions {
  append?: MiddlewareClass[]
  prepend?: MiddlewareClass[]
  remove?: MiddlewareClass[]
}

/** The `m` in withMiddleware((m) => …): edits the kernel's global middleware and the router's groups and aliases. */
export class MiddlewareConfiguration implements MiddlewareConfigurator {
  constructor(
    private readonly kernel: Kernel,
    private readonly router: Router,
    private readonly config?: ConfigRepository,
  ) {}

  append(...middleware: MiddlewareClass[]): this {
    this.kernel.appendMiddleware(...middleware)
    return this
  }

  prepend(...middleware: MiddlewareClass[]): this {
    this.kernel.prependMiddleware(...middleware)
    return this
  }

  /** A copy of the global list, in order (Laravel 11's getGlobalMiddleware()). */
  getGlobalMiddleware(): MiddlewareClass[] {
    return this.kernel.getGlobalMiddleware()
  }

  /** Takes middleware out of the global list (Laravel 11's remove()); one that isn't there is ignored. */
  remove(...middleware: MiddlewareClass[]): this {
    this.kernel.removeMiddleware(...middleware)
    return this
  }

  /**
   * Fields TrimStrings leaves as sent (dotted keys, added to the password fields), and callbacks that leave a whole
   * request untouched. Stored in config('http.trim_strings_except'), so each app has its own.
   */
  trimStrings(options: { except?: Array<string | ((request: HttpRequest) => boolean)> }): this {
    return this.#addTo('http.trim_strings_except', options.except ?? [])
  }

  /** Callbacks that leave a whole request's empty strings as sent. Stored in config('http.convert_empty_strings_except'). */
  convertEmptyStringsToNull(options: { except?: Array<(request: HttpRequest) => boolean> }): this {
    return this.#addTo('http.convert_empty_strings_except', options.except ?? [])
  }

  /**
   * Laravel 11's trustHosts(): puts TrustHosts in the global list, after what was prepended and before the framework's
   * own middleware, and stores the options in config('http.trusted_hosts').
   */
  trustHosts(options: TrustHostsOptions = {}): this {
    const list = this.kernel.getGlobalMiddleware().filter((cls) => cls !== TrustHosts)
    const at = list.findIndex((cls) => FRAMEWORK_GLOBALS.includes(cls))
    list.splice(at === -1 ? 0 : at, 0, TrustHosts)
    this.kernel.setGlobalMiddleware(list)
    this.config?.set('http.trusted_hosts', options)
    return this
  }

  /** Paths that still answer while the app is down (Laravel 11's preventRequestsDuringMaintenance(except:)). */
  preventRequestsDuringMaintenance(options: { except?: string[] }): this {
    return this.#addTo('http.maintenance_except', options.except ?? [])
  }

  web(options: GroupOptions): this {
    return this.#modifyGroup('web', options)
  }

  api(options: GroupOptions): this {
    return this.#modifyGroup('api', options)
  }

  alias(aliases: Record<string, MiddlewareClass>): this {
    for (const [name, middleware] of Object.entries(aliases)) this.router.aliasMiddleware(name, middleware)
    return this
  }

  group(name: string, middleware: Array<MiddlewareClass | string>): this {
    this.router.middlewareGroup(name, middleware)
    return this
  }

  /** Stored in config('http.csrf_except'), which the Session component's VerifyCsrfToken reads. */
  validateCsrfTokens(options: { except: string[] }): this {
    const current = this.config?.get<string[]>('http.csrf_except', []) ?? []
    this.config?.set('http.csrf_except', [...current, ...options.except])
    return this
  }

  /** Stored in config('http.redirect_guests_to'), which the Auth middleware and the exception handler read. */
  redirectGuestsTo(url: string | ((request: HttpRequest) => string)): this {
    this.config?.set('http.redirect_guests_to', url)
    return this
  }

  /** Laravel 11's redirectUsersTo(): stored in config('http.redirect_users_to') for Auth's RedirectIfAuthenticated. */
  redirectUsersTo(url: string | ((request: HttpRequest) => string)): this {
    this.config?.set('http.redirect_users_to', url)
    return this
  }

  #addTo(key: string, entries: unknown[]): this {
    const current = this.config?.get<unknown[]>(key, []) ?? []
    this.config?.set(key, [...current, ...entries])
    return this
  }

  /** Laravel's order: prepends, then the group minus removals, then appends. */
  #modifyGroup(name: string, { append = [], prepend = [], remove = [] }: GroupOptions): this {
    const current: MiddlewareReference[] = this.router.getMiddlewareGroups()[name] ?? []
    const moved = new Set<MiddlewareReference>([...append, ...prepend, ...remove])
    this.router.middlewareGroup(name, [...prepend, ...current.filter((entry) => !moved.has(entry)), ...append])
    return this
  }
}

/** Runs the withMiddleware() callbacks collected by the ApplicationBuilder (HttpServiceProvider calls this once booted). */
export function applyMiddlewareCallbacks(app: Application, kernel: Kernel): void {
  if (!app.bound(MiddlewareCallbacks)) return
  const callbacks = app.make(MiddlewareCallbacks) as Array<(configurator: MiddlewareConfigurator) => void>
  if (callbacks.length === 0) return
  const config = app.bound(ConfigRepository) ? app.make(ConfigRepository) : undefined
  const configurator = new MiddlewareConfiguration(kernel, app.make(Router), config)
  for (const callback of callbacks) callback(configurator)
}
