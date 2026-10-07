import { join } from 'node:path'
import {
  Application as ApplicationToken,
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  HttpKernel,
  type Application as ApplicationContract,
  type ServiceProvider,
  type ServiceProviderClass,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ClassRegistry, Str } from '@orieljs/support'
import { ApplicationBuilder } from './ApplicationBuilder'
import { ProviderBootError, ProviderRegisterError } from './errors'
import { Vite } from './Vite'

type LifecycleCallback = (app: ApplicationContract) => void | Promise<void>

export class Application extends Container implements ApplicationContract {
  readonly version = '0.1.0-alpha.4'

  private readonly providers: ServiceProvider[] = []
  private readonly bootingCallbacks: LifecycleCallback[] = []
  private readonly bootedCallbacks: LifecycleCallback[] = []
  private readonly terminatingCallbacks: Array<() => void | Promise<void>> = []
  private bootPromise: Promise<void> | undefined
  private hasBooted = false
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
    const fallback = process.env.APP_ENV ?? 'production'
    const current = this.bound(ConfigRepository)
      ? String(this.make(ConfigRepository).get('app.env', fallback))
      : fallback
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

  /** If already booted, the callback runs immediately (a rejection surfaces as an unhandled rejection). */
  booted(callback: LifecycleCallback): void {
    this.bootedCallbacks.push(callback)
    if (this.hasBooted) void callback(this)
  }

  terminating(callback: () => void | Promise<void>): void {
    this.terminatingCallbacks.push(callback)
  }

  async handle(request: Request): Promise<Response> {
    await this.boot()
    const scope = this.createScope()
    return scope.run(() => scope.make(HttpKernel).handle(request))
  }

  async terminate(): Promise<void> {
    for (const callback of this.terminatingCallbacks) await callback()
  }

  private async runBoot(): Promise<void> {
    for (const callback of this.bootingCallbacks) await callback(this)
    // Index loop on purpose: providers registered during boot are appended and booted in this pass.
    for (let i = 0; i < this.providers.length; i++) await this.bootProvider(this.providers[i]!)
    this.hasBooted = true
    for (const callback of this.bootedCallbacks) await callback(this)
  }

  private async bootProvider(provider: ServiceProvider): Promise<void> {
    try {
      await provider.boot?.()
    } catch (error) {
      throw new ProviderBootError(provider.constructor.name, error)
    }
  }
}
