import type { Application } from '@orieljs/contracts'
import { ConsoleKernel, LogManager } from '@orieljs/contracts'
import { runConsole, runConsoleAndExit } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

function fakeApp(handle: (argv: string[]) => Promise<number>, logs?: { flush?(): Promise<void> }) {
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
    bound: (token: unknown) => token === ConsoleKernel || (token === LogManager && logs !== undefined),
    make: (token: unknown) => {
      if (token === LogManager && logs) return logs
      if (token !== ConsoleKernel) throw new Error('unexpected token')
      return kernel
    },
    terminate: async () => void events.push('terminate'),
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
  test('exits with the command exit code once the app has terminated', async () => {
    const { app, events } = fakeApp(async () => 3)
    await runConsoleAndExit(app, ['x'], (code) => void events.push(`exit:${code}`))
    expect(events).toEqual(['console:true', 'boot', 'handle', 'terminate', 'exit:3'])
  })

  test('flushes the log destinations after terminating and before exiting', async () => {
    const logs = { flush: async () => void events.push('flush') }
    const { app, events } = fakeApp(async () => 0, logs)
    await runConsoleAndExit(app, [], (code) => void events.push(`exit:${code}`))
    expect(events).toEqual(['console:true', 'boot', 'handle', 'terminate', 'flush', 'exit:0'])
  })

  test('flushes them when the command throws too, then rethrows without exiting', async () => {
    const logs = { flush: async () => void events.push('flush') }
    const { app, events } = fakeApp(async () => {
      throw new Error('boom')
    }, logs)
    await expect(runConsoleAndExit(app, [], (code) => void events.push(`exit:${code}`))).rejects.toThrow('boom')
    expect(events.slice(-2)).toEqual(['terminate', 'flush'])
  })

  test('a log manager without flush() (a replacement) is left alone', async () => {
    const { app, events } = fakeApp(async () => 0, {})
    await runConsoleAndExit(app, [], (code) => void events.push(`exit:${code}`))
    expect(events.at(-1)).toBe('exit:0')
  })
})
