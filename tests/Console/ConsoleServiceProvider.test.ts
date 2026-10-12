import { join } from 'node:path'
import { ConfigRepository, ConsoleKernel, Schedule as ScheduleToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { ConsoleServiceProvider, runConsole } from '@orieljs/console'
import { afterEach, describe, expect, test, vi } from 'vitest'

const basePath = join(import.meta.dirname, 'fixtures/app')

function create() {
  return Application.configure({ basePath })
    .withProviders([ConsoleServiceProvider])
    .withRouting({ console: 'routes/console.ts' })
    .create()
}

afterEach(() => {
  Container.setInstance(undefined)
  for (const key of ['APP_NAME', 'APP_ENV', 'APP_KEY']) delete process.env[key]
})

describe('ConsoleServiceProvider (real Application)', () => {
  test('binds ConsoleKernel and Schedule, and merges console config defaults', async () => {
    const app = await create()
    await app.boot()
    expect(app.bound(ConsoleKernel)).toBe(true)
    expect(app.bound(ScheduleToken)).toBe(true)
    expect(app.make(ConfigRepository).get('console.stubs')).toEqual({})
  })

  test('registers every built-in command, and none owned by another component', async () => {
    const app = await create()
    await app.boot()
    const names = Object.keys(app.make(ConsoleKernel).all())
    for (const expected of [
      'list',
      'help',
      'about',
      'test',
      'tinker',
      'schedule:run',
      'schedule:work',
      'schedule:list',
      'schedule:clear-cache',
      'make:controller',
      'make:model',
      'make:middleware',
      'make:request',
      'make:command',
      'make:event',
      'make:listener',
      'make:job',
      'make:mail',
      'make:notification',
      'make:policy',
      'make:provider',
      'make:seeder',
      'make:factory',
      'make:rule',
      'make:cast',
      'make:observer',
      'make:resource',
      'make:test',
    ]) {
      expect(names).toContain(expected)
    }
    // Owned by the database component, as in Laravel; make:model -m reaches it through this.call().
    expect(names).not.toContain('make:migration')
  })

  test('in the console, each app loads routes/console.ts and discovers app/Console/Commands', async () => {
    // Both apps exist before either boots, so the facade in routes/console.ts must resolve through app.run().
    const apps = [await create(), await create()]
    for (const app of apps) {
      app.setRunningInConsole(true)
      await app.boot()
      const kernel = app.make(ConsoleKernel)
      expect(kernel.all().greet?.description).toBe('Greet someone')
      expect(await kernel.call('greet', { name: 'Ann' })).toBe(0)
      expect(kernel.output()).toBe('Hello, Ann!\n')
      expect(await kernel.call('app:ping')).toBe(0)
      expect(kernel.output()).toBe('pong\n')
    }
  })

  test('outside the console, neither routes/console.ts nor app/Console/Commands is loaded', async () => {
    const app = await create()
    await app.boot()
    const names = Object.keys(app.make(ConsoleKernel).all())
    expect(names).not.toContain('greet')
    expect(names).not.toContain('app:ping')
  })

  test('a registered command runs end-to-end through the real kernel (call(), buffered — no stdout noise)', async () => {
    const app = await create()
    await app.boot()
    const kernel = app.make(ConsoleKernel)
    const code = await kernel.call('about')
    expect(code).toBe(0)
    expect(kernel.output()).toContain('Oriel Console Fixture')
  })

  test('runConsole(): boots the app, loads routes/console.ts, runs the command it registers, and terminates the app', async () => {
    const app = await create()
    const writes: string[] = []
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      writes.push(String(chunk))
      return true
    })
    let terminated = false
    app.terminating(() => {
      terminated = true
    })
    let code: number
    try {
      code = await runConsole(app, ['greet', 'Bob'])
    } finally {
      spy.mockRestore()
    }
    expect(code).toBe(0)
    expect(writes.join('')).toContain('Hello, Bob!')
    expect(terminated).toBe(true)
  })
})
