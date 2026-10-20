import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => {
  Container.setInstance(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const make = () => new Application('/srv/app')

describe('onShutdown() and shutdown()', () => {
  test('the callbacks run newest first, so what was registered later (and may use the rest) closes first', async () => {
    const app = make()
    const log: string[] = []
    app.onShutdown(() => void log.push('log'))
    app.onShutdown(async () => {
      await Promise.resolve()
      log.push('database')
    })
    app.onShutdown(() => void log.push('app'))
    await app.shutdown()
    expect(log).toEqual(['app', 'database', 'log'])
  })

  test('they run once: a second shutdown() returns the same promise and runs nothing again', async () => {
    const app = make()
    let runs = 0
    app.onShutdown(() => void runs++)
    const first = app.shutdown()
    expect(app.shutdown()).toBe(first)
    await first
    await app.shutdown()
    expect(runs).toBe(1)
  })

  test('terminate() runs after every request and never runs them', async () => {
    const app = make()
    let ran = false
    app.onShutdown(() => void (ran = true))
    await app.terminate()
    expect(ran).toBe(false)
  })

  test('a callback that throws or rejects is printed and the others still run; shutdown() never rejects', async () => {
    const app = make()
    const printed: unknown[] = []
    vi.spyOn(console, 'error').mockImplementation((error: unknown) => void printed.push(error))
    const log: string[] = []
    app.onShutdown(() => void log.push('first registered'))
    app.onShutdown(async () => {
      throw new Error('redis is gone')
    })
    app.onShutdown(() => {
      throw new Error('pool already ended')
    })
    await expect(app.shutdown()).resolves.toBeUndefined()
    expect(log).toEqual(['first registered'])
    expect(printed.map((error) => (error as Error).message)).toEqual(['pool already ended', 'redis is gone'])
  })

  test('a callback that never settles is given up on after 10 seconds, so the process can still exit', async () => {
    vi.useFakeTimers()
    const app = make()
    const printed: unknown[] = []
    vi.spyOn(console, 'error').mockImplementation((message: unknown) => void printed.push(message))
    app.onShutdown(() => new Promise<void>(() => {}))
    let done = false
    void app.shutdown().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(9_999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
    expect(printed).toEqual(['The shutdown callbacks did not finish within 10 seconds; carrying on with the exit.'])
  })

  test('with nothing registered there is nothing to do, and no timer is left behind', async () => {
    vi.useFakeTimers()
    await make().shutdown()
    expect(vi.getTimerCount()).toBe(0)
  })
})
