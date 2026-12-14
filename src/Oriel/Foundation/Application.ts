import { join } from 'node:path'
import {
  Application as ApplicationToken,
  ClassNames,
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  HttpKernel,
  MaintenanceMode,
  type Application as ApplicationContract,
  type RequestSource,
  type ServiceProvider,
  type ServiceProviderClass,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ClassRegistry, HttpResponse, Str } from '@orieljs/support'
import { ApplicationBuilder } from './ApplicationBuilder'
import { ClassNameMap } from './ClassNames'
import { ProviderBootError, ProviderRegisterError } from './errors'
import { Vite } from './Vite'

type LifecycleCallback = (app: ApplicationContract) => void | Promise<void>

/** How long shutdown() waits for its callbacks before giving up, so a hung close never keeps the process alive. */
const SHUTDOWN_TIMEOUT_MS = 10_000

/** config('app.env') when it isn't set. */
const NO_ENV: unique symbol = Symbol('no app.env')

export class Application extends Container implements ApplicationContract {
  readonly version = '0.1.0-beta.4'

  private readonly providers: ServiceProvider[] = []
  private readonly bootingCallbacks: LifecycleCallback[] = []
  private readonly bootedCallbacks: LifecycleCallback[] = []
  private readonly terminatingCallbacks: Array<() => void | Promise<void>> = []
  private readonly shutdownCallbacks: Array<() => void | Promise<void>> = []
  private shutdownPromise: Promise<void> | undefined
  private bootPromise: Promise<void> | undefined
  private hasBooted = false
  /** Whether runBoot() is walking the booted callbacks, so booted() leaves a new one to that pass. */
  private firingBooted = false
  private inConsole = false

  constructor(private readonly base: string) {
    super()
    Container.setInstance(this)
    this.instance(ApplicationToken, this)
    // The class too: otherwise inject(Application) would build a second app and hijack the global instance.
    this.instance(Application, this)
    this.singleton(ClassRegistryToken, ClassRegistry)
    // One per request: a CSP nonce set with vite().useCspNonce() must not leak into other requests.
    this.scoped(Vite, () => new Vite(this))
    this.singleton(ClassNames, () => new ClassNameMap(this))
  }

  /** Entry point used by bootstrap/app.ts. */
  static configure(options: { basePath: string }): ApplicationBuilder {
    return new ApplicationBuilder(new Application(options.basePath))
  }

  basePath(path = ''): string { return join(this.base, path) }
  appPath(path = ''): string { return this.basePath(join('app', path)) }
  bootstrapPath(path = ''): string { return this.basePath(join('bootstrap', path)) }
  configPath(path = ''): string { return this.basePath(join('config', path)) }
  databasePath(path = ''): string { return this.basePath(join('database', path)) }
  publicPath(path = ''): string { return this.basePath(join('public', path)) }
  resourcePath(path = ''): string { return this.basePath(join('resources', path)) }
  storagePath(path = ''): string { return this.basePath(join('storage', path)) }

  environment(): string
  environment(...environments: string[]): boolean
  environment(...environments: string[]): string | boolean {
    // process.env is read only when config has no app.env: it is slow to read, and this runs on every request.
    const configured = this.bound(ConfigRepository) ? this.make(ConfigRepository).get<unknown>('app.env', NO_ENV) : NO_ENV
    const current = configured === NO_ENV ? (process.env.APP_ENV ?? 'production') : String(configured)
    return environments.length === 0 ? current : environments.some((pattern) => Str.is(pattern, current))
  }

  isProduction(): boolean { return this.environment('production') }
  isLocal(): boolean { return this.environment('local') }
  runningUnitTests(): boolean { return this.environment('testing') }
  runningInConsole(): boolean { return this.inConsole }
  setRunningInConsole(value = true): void { this.inConsole = value }

  async register(provider: ServiceProvider | ServiceProviderClass): Promise<ServiceProvider> {
    const cls = typeof provider === 'function' ? provider : provider.constructor
    const existing = this.providers.find((p) => p.constructor === cls)
    if (existing) return existing

    const instance = typeof provider === 'function' ? new provider(this) : provider
    try {
      instance.register?.()
    } catch (error) {
      throw new ProviderRegisterError(instance.constructor.name, error)
    }
    this.providers.push(instance)
    if (this.hasBooted) await this.bootProvider(instance)
    return instance
  }

  getProviders(): ServiceProvider[] {
    return [...this.providers]
  }

  boot(): Promise<void> {
    return (this.bootPromise ??= this.runBoot())
  }

  isBooted(): boolean {
    return this.hasBooted
  }

  booting(callback: LifecycleCallback): void {
    this.bootingCallbacks.push(callback)
  }

  /**
   * If already booted, the callback runs immediately (a rejection surfaces as an unhandled rejection). One added while
   * the booted callbacks run is run by them, once.
   */
  booted(callback: LifecycleCallback): void {
    this.bootedCallbacks.push(callback)
    if (this.hasBooted && !this.firingBooted) void callback(this)
  }

  terminating(callback: () => void | Promise<void>): void {
    this.terminatingCallbacks.push(callback)
  }

  async handle(request: Request): Promise<Response> {
    await this.boot()
    const scope = this.createScope()
    return scope.run(() => scope.make(HttpKernel).handle(request))
  }

  async handleSource(source: RequestSource): Promise<HttpResponse> {
    await this.boot()
    const scope = this.createScope()
    return scope.run(async () => {
      const kernel = scope.make(HttpKernel)
      // A kernel written before handleSource() existed answers the source's web Request.
      if (kernel.handleSource === undefined) return HttpResponse.from(await kernel.handle(source.toWeb()))
      return kernel.handleSource(source)
    })
  }

  async terminate(): Promise<void> {
    for (const callback of this.terminatingCallbacks) await callback()
  }

  /**
   * A callback for the end of the process (the CLI after its command, the server on SIGTERM): close DB pools, Redis
   * clients and log files. Not in Laravel, whose PHP processes end with each request.
   */
  /** The maintenance mode driver `app.maintenance.driver` names, bound by the Http service provider. */
  maintenanceMode(): MaintenanceMode {
    return this.make(MaintenanceMode)
  }

  /** Whether `oriel down` put the app in maintenance mode (Laravel's isDownForMaintenance()). */
  async isDownForMaintenance(): Promise<boolean> {
    return this.bound(MaintenanceMode) ? this.make(MaintenanceMode).active() : false
  }

  onShutdown(callback: () => void | Promise<void>): void {
    this.shutdownCallbacks.push(callback)
  }

  /**
   * Runs the shutdown callbacks once (a second call returns the same promise), newest first: an app's own callbacks
   * run before the framework closes what they use, then the framework's in the reverse of its providers' order (the
   * queue, database and cache connections close, then the log is written, then the session store closes). A failing
   * callback is printed with console.error (the log may be closed already) and the others still run; after 10 seconds
   * the rest are given up on, so the process can still exit. Never rejects.
   */
  shutdown(): Promise<void> {
    return (this.shutdownPromise ??= this.runShutdown())
  }

  private async runShutdown(): Promise<void> {
    if (this.shutdownCallbacks.length === 0) return
    const callbacks = [...this.shutdownCallbacks].reverse()
    const run = (async () => {
      for (const callback of callbacks) {
        try {
          await callback()
        } catch (error) {
          console.error(error)
        }
      }
      return 'done' as const
    })()
    let timer: ReturnType<typeof setTimeout> | undefined
    // Not unref'd: if a callback hangs on a promise and nothing else is left, the process must still reach its exit.
    const deadline = new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), SHUTDOWN_TIMEOUT_MS)))
    const outcome = await Promise.race([run, deadline])
    clearTimeout(timer)
    if (outcome === 'timeout') {
      console.error(`The shutdown callbacks did not finish within ${SHUTDOWN_TIMEOUT_MS / 1000} seconds; carrying on with the exit.`)
    }
  }

  private async runBoot(): Promise<void> {
    for (const callback of this.bootingCallbacks) await callback(this)
    // Index loop on purpose: providers registered during boot are appended and booted in this pass.
    for (let i = 0; i < this.providers.length; i++) await this.bootProvider(this.providers[i]!)
    this.hasBooted = true
    // The live array is walked, so a callback added during the pass is reached, in order, and awaited.
    this.firingBooted = true
    try {
      for (const callback of this.bootedCallbacks) await callback(this)
    } finally {
      this.firingBooted = false
    }
  }

  private async bootProvider(provider: ServiceProvider): Promise<void> {
    try {
      await provider.boot?.()
    } catch (error) {
      throw new ProviderBootError(provider.constructor.name, error)
    }
  }
}
