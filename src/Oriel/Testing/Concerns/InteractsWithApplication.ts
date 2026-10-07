import {
  DatabaseManager,
  type Application,
  type ServiceProvider,
  type ServiceProviderClass,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application as FoundationApplication, Vite, ViteHtml } from '@orieljs/foundation'
import { applyEnvironment, TESTING_ENVIRONMENT } from '../environment'

/** The test runner's per-test hooks. Pass Vitest's: `{ beforeEach, afterEach }`. */
export interface TestHooks {
  beforeEach(fn: () => unknown): void
  afterEach(fn: () => unknown): void
}

/** A Laravel-style trait (RefreshDatabase, …): setUp runs after the app boots; clean-up goes in beforeApplicationDestroyed. */
export interface TestTrait {
  setUp(test: InteractsWithApplication): void | Promise<void>
}

export interface BootOptions {
  hooks?: TestHooks
  /** Extra traits for this file, like `use RefreshDatabase;`. */
  uses?: TestTrait[]
}

type Callback = () => void | Promise<void>

const globalHooks = (): TestHooks | undefined => {
  const g = globalThis as { beforeEach?: TestHooks['beforeEach']; afterEach?: TestHooks['afterEach'] }
  return typeof g.beforeEach === 'function' && typeof g.afterEach === 'function'
    ? { beforeEach: g.beforeEach, afterEach: g.afterEach }
    : undefined
}

/**
 * Laravel's TestCase lifecycle: a brand-new application for every test (createApplication() → boot → traits),
 * and a full teardown after it, so no state survives from one test to the next.
 */
export abstract class InteractsWithApplication {
  /** Set once in tests/TestCase.ts: `static override hooks = { beforeEach, afterEach }` (from vitest). */
  static hooks?: TestHooks

  /** Traits this test case uses (Laravel's `use RefreshDatabase;`). */
  readonly uses: TestTrait[] = []

  private application: Application | undefined
  private extraTraits: TestTrait[] = []
  private destroying: Callback[] = []

  /**
   * Creates the test case and registers its setUp/tearDown as beforeEach/afterEach hooks.
   * `const t = TestCase.boot()` at the top of a test file (or inside a describe block).
   */
  static boot<T extends InteractsWithApplication>(this: (new () => T) & { hooks?: TestHooks }, options: BootOptions = {}): T {
    const hooks = options.hooks ?? this.hooks ?? globalHooks()
    if (hooks === undefined) {
      throw new Error(
        'TestCase.boot() needs the test runner hooks: set `static override hooks = { beforeEach, afterEach }` ' +
          '(imported from vitest) in tests/TestCase.ts, or pass { hooks }.',
      )
    }
    const test = new this()
    test.extraTraits = [...(options.uses ?? [])]
    hooks.beforeEach(() => test.setUp())
    hooks.afterEach(() => test.tearDown())
    return test
  }

  /** The current test's application. */
  get app(): Application {
    if (this.application === undefined) {
      throw new Error('There is no application outside a test: use it inside test() (after TestCase.boot()).')
    }
    return this.application
  }

  /**
   * A fresh application for one test. tests/TestCase.ts overrides this to call bootstrap/app's factory.
   * The default builds one at basePath() with providers(), for package tests with no skeleton.
   */
  createApplication(): Promise<Application> {
    return FoundationApplication.configure({ basePath: this.basePath() }).withProviders(this.providers()).create()
  }

  /** Used by the default createApplication(). */
  protected basePath(): string {
    return process.cwd()
  }

  /** Used by the default createApplication(). */
  protected providers(): Array<ServiceProvider | ServiceProviderClass> {
    return []
  }

  /** The variables applied (unless already set) before each application is created. */
  protected environment(): Record<string, string> {
    return { ...TESTING_ENVIRONMENT }
  }

  /** Adjust the fresh app before it boots, e.g. `app.make(ConfigRepository).set('mail.default', 'array')`. */
  protected defineEnvironment(_app: Application): void | Promise<void> {}

  async setUp(): Promise<void> {
    applyEnvironment(this.environment())
    const app = await this.createApplication()
    this.application = app
    app.setRunningInConsole(true)
    await this.defineEnvironment(app)
    await app.boot()
    for (const trait of [...this.uses, ...this.extraTraits]) await trait.setUp(this)
  }

  async tearDown(): Promise<void> {
    const app = this.application
    if (app === undefined) return
    try {
      for (const callback of this.destroying) await callback()
      if (app.resolved(DatabaseManager)) await disconnectAll(app.make(DatabaseManager))
    } finally {
      this.destroying = []
      this.application = undefined
      const global: unknown = Container.getInstance()
      if (global === app) Container.setInstance(undefined)
    }
  }

  /**
   * Laravel's withoutVite(): in this test's requests vite([...]) and viteReactRefresh() render nothing, so feature
   * tests of pages pass before `vite build` has written public/build/manifest.json.
   */
  withoutVite(): this {
    const app = this.app
    app.scoped(Vite, () => new WithoutVite(app))
    return this
  }

  /** Runs in tearDown(), before the application is thrown away (in registration order). */
  beforeApplicationDestroyed(callback: Callback): void {
    this.destroying.push(callback)
  }
}

/** The Vite that withoutVite() swaps in: no tags, no assets, no manifest needed. */
class WithoutVite extends Vite {
  override tags(): ViteHtml {
    return new ViteHtml('')
  }

  override reactRefresh(): ViteHtml | undefined {
    return undefined
  }

  override asset(): string {
    return ''
  }

  override content(): string {
    return ''
  }

  override manifestHash(): string | undefined {
    return undefined
  }

  override preloadedAssets(): Record<string, string[]> {
    return {}
  }

  override toHtml(): string {
    return ''
  }
}

/** Closes every database connection the test opened (Database's disconnectAll() when present, else the default). */
async function disconnectAll(db: DatabaseManager): Promise<void> {
  const manager = db as DatabaseManager & { disconnectAll?(): Promise<void> }
  if (typeof manager.disconnectAll === 'function') await manager.disconnectAll()
  else await manager.disconnect()
}
