import { join } from 'node:path'
import type { Application } from '@orieljs/contracts'
import { ConsoleKernel } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application as RealApplication } from '@orieljs/foundation'
import { ConsoleServiceProvider, runConsole, runConsoleAndExit } from '@orieljs/console'
import { afterEach, describe, expect, test, vi } from 'vitest'

function fakeApp(handle: (argv: string[]) => Promise<number>) {
  const events: string[] = []
  const kernel = {
    handle: (argv: string[]) => {
      events.push('handle')
      return handle(argv)
    },
    call: async () => 0,
    output: () => '',
    all: () => ({}),
    register: () => {},
    command: () => ({}) as never,
  }
  const app = {
    setRunningInConsole: (value = true) => void events.push(`console:${String(value)}`),
    boot: async () => void events.push('boot'),
    bound: (token: unknown) => token === ConsoleKernel,
    make: (token: unknown) => {
      if (token !== ConsoleKernel) throw new Error('unexpected token')
      return kernel
    },
    terminate: async () => void events.push('terminate'),
    shutdown: async () => void events.push('shutdown'),
  } as unknown as Application
  return { app, events }
}

describe('runConsole()', () => {
  test('marks the app as running in the console, boots it, runs the command, then terminates it', async () => {
    const { app, events } = fakeApp(async (argv) => argv.length)
    expect(await runConsole(app, ['a', 'b'])).toBe(2)
    expect(events).toEqual(['console:true', 'boot', 'handle', 'terminate'])
  })

  test('terminates the app even when the kernel throws', async () => {
    const { app, events } = fakeApp(async () => {
      throw new Error('boom')
    })
    await expect(runConsole(app, [])).rejects.toThrow('boom')
    expect(events.at(-1)).toBe('terminate')
  })

  test('terminates the app even when boot throws', async () => {
    const events: string[] = []
    const app = {
      setRunningInConsole: (value = true) => void events.push(`console:${String(value)}`),
      boot: async () => {
        events.push('boot')
        throw new Error('boot failed')
      },
      make: () => {
        throw new Error('should not resolve the kernel when boot fails')
      },
      terminate: async () => void events.push('terminate'),
    } as unknown as Application
    await expect(runConsole(app, [])).rejects.toThrow('boot failed')
    expect(events).toEqual(['console:true', 'boot', 'terminate'])
  })
})

describe('runConsoleAndExit()', () => {
  test('exits with the command exit code once the app has terminated and shut down', async () => {
    const { app, events } = fakeApp(async () => 3)
    await runConsoleAndExit(app, ['x'], (code) => void events.push(`exit:${code}`))
    expect(events).toEqual(['console:true', 'boot', 'handle', 'terminate', 'shutdown', 'exit:3'])
  })

  const boom = async (): Promise<number> => {
    throw new Error('boom')
  }
  const withoutListeners = (event: 'uncaughtException' | 'unhandledRejection') => {
    const listeners = process.listeners(event as never)
    process.removeAllListeners(event)
    return () => listeners.forEach((listener) => process.on(event, listener))
  }

  test('when the command throws, shuts the app down too, prints the error and exits with 1', async () => {
    const { app, events } = fakeApp(boom)
    const restore = [withoutListeners('uncaughtException'), withoutListeners('unhandledRejection')]
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await runConsoleAndExit(app, [], (code) => void events.push(`exit:${code}`))
      expect(events.slice(-3)).toEqual(['terminate', 'shutdown', 'exit:1'])
      expect(printed).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }))
    } finally {
      printed.mockRestore()
      for (const put of restore) put()
    }
  })

  test("an app that listens for uncaught errors gets the error, as Node would give it", async () => {
    const { app, events } = fakeApp(boom)
    const listener = () => {}
    process.on('uncaughtException', listener)
    try {
      await expect(runConsoleAndExit(app, [], (code) => void events.push(`exit:${code}`))).rejects.toThrow('boom')
      expect(events.slice(-2)).toEqual(['terminate', 'shutdown'])
    } finally {
      process.off('uncaughtException', listener)
    }
  })
})

describe('serve', () => {
  afterEach(() => {
    Container.setInstance(undefined)
    for (const key of ['APP_NAME', 'APP_ENV', 'APP_KEY']) delete process.env[key]
  })

  test('serve boots the app as not running in the console', async () => {
    const { app, events } = fakeApp(async () => 0)
    expect(await runConsole(app, ['serve', '--port=8080'])).toBe(0)
    expect(events).toEqual(['console:false', 'boot', 'handle', 'terminate'])
  })

  test('--env=local serve is serve too', async () => {
    for (const argv of [['--env=local', 'serve'], ['-n', 'serve'], ['--env', 'local', 'serve', '--watch']]) {
      const { app, events } = fakeApp(async () => 0)
      await runConsole(app, argv)
      expect([argv, events[0]]).toEqual([argv, 'console:false'])
    }
  })

  test('every other command boots in the console', async () => {
    for (const argv of [['migrate'], ['tinker'], ['queue:work'], ['schedule:work'], ['-n', 'migrate'], [], ['help', 'serve']]) {
      const { app, events } = fakeApp(async () => 0)
      await runConsole(app, argv)
      expect([argv, events[0]]).toEqual([argv, 'console:true'])
    }
  })

  test('a real app serving skips app/Console/Commands and routes/console.ts', async () => {
    const app = await RealApplication.configure({ basePath: join(import.meta.dirname, 'fixtures/app') })
      .withProviders([ConsoleServiceProvider])
      .withRouting({ console: 'routes/console.ts' })
      .create()
    let served = false
    let commands: string[] = []
    app.booting(() => {
      app.make(ConsoleKernel).command('serve', () => {
        served = true
        commands = Object.keys(app.make(ConsoleKernel).all())
      })
    })
    expect(await runConsole(app, ['serve'])).toBe(0)
    expect(served).toBe(true)
    expect(app.runningInConsole()).toBe(false)
    expect(commands).toContain('serve')
    expect(commands).not.toContain('app:ping')
    expect(commands).not.toContain('greet')
  })
})
