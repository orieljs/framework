import { join } from 'node:path'
import { ConfigRepository, DatabaseManager, token, type Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ServiceProvider } from '@orieljs/support'
import { InteractsWithApplication, TestCase, TESTING_ENVIRONMENT, type TestHooks, type TestTrait } from '@orieljs/testing'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const Booted = token<{ booted: boolean; sawName?: unknown }>('Test.Booted')

class RecordingProvider extends ServiceProvider {
  override register(): void {
    this.app.singleton(Booted, () => ({ booted: false }))
  }
  override boot(): void {
    const state = this.app.make(Booted)
    state.booted = true
    state.sawName = this.app.make(ConfigRepository).get('app.name')
  }
}

class FixtureTest extends TestCase {
  protected override basePath(): string {
    return join(import.meta.dirname, 'fixtures/app')
  }
  protected override providers() {
    return [RecordingProvider]
  }
}

/** Collects the hooks boot() registers, so a test can drive the lifecycle by hand. */
function manualHooks(): TestHooks & { before: Array<() => unknown>; after: Array<() => unknown> } {
  const before: Array<() => unknown> = []
  const after: Array<() => unknown> = []
  return { before, after, beforeEach: (fn) => void before.push(fn), afterEach: (fn) => void after.push(fn) }
}

async function run(hooks: ReturnType<typeof manualHooks>, body: () => unknown): Promise<void> {
  for (const fn of hooks.before) await fn()
  try {
    await body()
  } finally {
    for (const fn of hooks.after) await fn()
  }
}

describe('lifecycle', () => {
  test('boot() registers setUp/tearDown and every test gets a brand-new, booted application', async () => {
    const hooks = manualHooks()
    const t = FixtureTest.boot({ hooks })
    expect(hooks.before).toHaveLength(1)
    expect(hooks.after).toHaveLength(1)

    const apps: Application[] = []
    for (let i = 0; i < 2; i++) {
      await run(hooks, () => {
        apps.push(t.app)
        expect(t.app.isBooted()).toBe(true)
        expect(t.app.make(Booted).booted).toBe(true)
        expect(Container.getInstance()).toBe(t.app)
      })
    }
    expect(apps[0]).not.toBe(apps[1])
    expect(Container.getInstance()).toBeUndefined()
    expect(() => t.app).toThrow('There is no application outside a test')
  })

  test('the app runs in the console, in the testing environment (CSRF is skipped for unit tests)', async () => {
    const hooks = manualHooks()
    const t = FixtureTest.boot({ hooks })
    await run(hooks, () => {
      expect(process.env.APP_ENV).toBe('testing')
      expect(t.app.runningInConsole()).toBe(true)
      expect(t.app.runningUnitTests()).toBe(true)
    })
  })

  test('phpunit.xml defaults fill unset variables only', async () => {
    const saved = { ...process.env }
    try {
      delete process.env.SESSION_DRIVER
      process.env.DB_CONNECTION = 'pgsql'
      const hooks = manualHooks()
      FixtureTest.boot({ hooks })
      await run(hooks, () => {
        expect(process.env.SESSION_DRIVER).toBe(TESTING_ENVIRONMENT.SESSION_DRIVER)
        expect(process.env.DB_CONNECTION).toBe('pgsql')
      })
    } finally {
      process.env = saved
    }
  })

  test('config changes made in one test never reach the next test\'s application', async () => {
    const hooks = manualHooks()
    const t = FixtureTest.boot({ hooks })
    await run(hooks, () => {
      const config = t.app.make(ConfigRepository)
      config.set('app.name', 'changed')
      config.push('app.nested.list', 'b')
    })
    await run(hooks, () => {
      expect(t.app.make(ConfigRepository).get('app.name')).toBe('Fixture')
      expect(t.app.make(ConfigRepository).get('app.nested.list')).toEqual(['a'])
    })
  })

  test('defineEnvironment() runs before the providers boot', async () => {
    class Configured extends FixtureTest {
      protected override defineEnvironment(app: Application): void {
        app.make(ConfigRepository).set('app.name', 'Defined')
      }
    }
    const hooks = manualHooks()
    const t = Configured.boot({ hooks })
    await run(hooks, () => expect(t.app.make(Booted).sawName).toBe('Defined'))
  })

  test('traits set up after boot; beforeApplicationDestroyed callbacks run in order at tearDown', async () => {
    const events: string[] = []
    const Trait: TestTrait = {
      setUp(test) {
        events.push(`setUp booted=${test.app.isBooted()}`)
        test.beforeApplicationDestroyed(() => void events.push('first'))
        test.beforeApplicationDestroyed(async () => void events.push(`second app=${test.app.isBooted()}`))
      },
    }
    class WithTrait extends FixtureTest {
      override readonly uses = [Trait]
    }
    const hooks = manualHooks()
    WithTrait.boot({ hooks })
    await run(hooks, () => void events.push('test'))
    await run(hooks, () => void events.push('test'))
    expect(events).toEqual(['setUp booted=true', 'test', 'first', 'second app=true', 'setUp booted=true', 'test', 'first', 'second app=true'])
  })

  test('boot({ uses }) adds traits for one file', async () => {
    const seen: string[] = []
    const hooks = manualHooks()
    FixtureTest.boot({ hooks, uses: [{ setUp: () => void seen.push('used') }] })
    await run(hooks, () => {})
    expect(seen).toEqual(['used'])
  })

  test('tearDown disconnects the database when the test used it', async () => {
    const calls: string[] = []
    class WithDatabase extends FixtureTest {
      protected override defineEnvironment(app: Application): void {
        app.singleton(DatabaseManager, () => ({ disconnectAll: async () => void calls.push('all') }) as unknown as DatabaseManager)
      }
    }
    const hooks = manualHooks()
    const t = WithDatabase.boot({ hooks })
    await run(hooks, () => {}) // never resolved: nothing to close
    await run(hooks, () => void t.app.make(DatabaseManager))
    expect(calls).toEqual(['all'])
  })

  test('tearDown still clears the application when a callback throws', async () => {
    const hooks = manualHooks()
    const t = FixtureTest.boot({ hooks })
    await hooks.before[0]!()
    t.beforeApplicationDestroyed(() => {
      throw new Error('cleanup failed')
    })
    await expect(hooks.after[0]!()).rejects.toThrow('cleanup failed')
    expect(Container.getInstance()).toBeUndefined()
    expect(() => t.app).toThrow()
  })

  test('boot() without hooks explains how to pass them', () => {
    const g = globalThis as { beforeEach?: unknown }
    const saved = g.beforeEach
    delete g.beforeEach
    try {
      expect(() => FixtureTest.boot()).toThrow('static override hooks = { beforeEach, afterEach }')
    } finally {
      if (saved !== undefined) g.beforeEach = saved
    }
  })
})

describe('with the real Vitest hooks', () => {
  class HookedTest extends FixtureTest {
    static override hooks = { beforeEach, afterEach }
  }
  const t = HookedTest.boot()
  const seen: Application[] = []

  test('first test', () => {
    seen.push(t.app)
    expect(t.app.make(Booted).booted).toBe(true)
  })

  test('second test gets another application', () => {
    seen.push(t.app)
    expect(seen[0]).not.toBe(seen[1])
    expect(t).toBeInstanceOf(InteractsWithApplication)
  })
})
