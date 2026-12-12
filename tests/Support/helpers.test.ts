import { Application, ConfigRepository, ExceptionHandler, token } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application as App } from '@orieljs/foundation'
import { app, collect, config, HttpResponse, now, report, rescue, retry, tap, value } from '@orieljs/support'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

function boot() {
  const c = new Container()
  const items: Record<string, unknown> = { 'app.name': 'Oriel' }
  c.instance(Application, c as unknown as Application)
  c.instance(ConfigRepository, {
    has: (k: string) => k in items,
    get: (k: string, d?: unknown) => items[k] ?? d,
    set: (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === 'string') items[k] = v; else Object.assign(items, k) },
    push: () => {},
    all: () => items,
  } as ConfigRepository)
  Container.setInstance(c)
  return c
}

test('app() returns the application, or resolves an abstract', () => {
  const c = boot()
  const Answer = token<number>('Test.Answer')
  c.instance(Answer, 42)
  expect(app()).toBe(c)
  expect(app(Answer)).toBe(42)
})

test('config() get, get with default, set via object, and repository access', () => {
  boot()
  expect(config('app.name')).toBe('Oriel')
  expect(config('app.missing', 'd')).toBe('d')
  config({ 'app.env': 'testing' })
  expect(config('app.env')).toBe('testing')
  expect(config().has('app.name')).toBe(true)
})

test('now / value / tap / collect', () => {
  expect(now()).toBeInstanceOf(Date)
  expect(value(() => 3)).toBe(3)
  expect(value(3)).toBe(3)
  const obj = { n: 1 }
  expect(tap(obj, (o) => { o.n = 2 })).toBe(obj)
  expect(obj.n).toBe(2)
  expect(collect([1, 2]).sum()).toBe(3)
})

test('retry() retries, waits between attempts, and rethrows the last error', async () => {
  const fn = vi.fn().mockRejectedValueOnce(new Error('1')).mockResolvedValueOnce('ok')
  expect(await retry(3, fn, 1)).toBe('ok')
  expect(fn).toHaveBeenCalledTimes(2)
  expect(fn).toHaveBeenNthCalledWith(2, 2)

  const always = vi.fn().mockRejectedValue(new Error('nope'))
  await expect(retry(2, always)).rejects.toThrow('nope')
  expect(always).toHaveBeenCalledTimes(2)

  const unwanted = vi.fn().mockRejectedValue(new TypeError('stop'))
  await expect(retry(5, unwanted, 0, (e) => !(e instanceof TypeError))).rejects.toThrow('stop')
  expect(unwanted).toHaveBeenCalledTimes(1)
})

describe('app() inside a request scope', () => {
  const Scoped = token<{ n: number }>('Test.Scoped')
  const PerRequest = token<string>('Test.PerRequest')

  test('at the root, app() is the application itself', () => {
    const application = new App('/srv/app')
    expect(app()).toBe(application)
  })

  test('app().make() resolves through the current scope', () => {
    const application = new App('/srv/app')
    application.scoped(Scoped, () => ({ n: Math.random() }))
    const scope = application.createScope()
    const fromApp = scope.run(() => app().make(Scoped))
    expect(fromApp).toBe(scope.make(Scoped))
    expect(scope.run(() => app().bound(Scoped))).toBe(true)
  })

  test('app().instance() inside a scope does not leak to the root', () => {
    const application = new App('/srv/app')
    const scope = application.createScope()
    scope.run(() => app().instance(PerRequest, 'mine'))
    expect(scope.make(PerRequest)).toBe('mine')
    expect(scope.run(() => app().resolved(PerRequest))).toBe(true)
    expect(application.bound(PerRequest)).toBe(false)
    expect(application.createScope().bound(PerRequest)).toBe(false)
  })

  test('app().createScope() and app().run() use the current scope', () => {
    const application = new App('/srv/app')
    const scope = application.createScope()
    scope.instance(PerRequest, 'outer')
    const nested = scope.run(() => app().createScope())
    expect(nested.make(PerRequest)).toBe('outer')
    expect(scope.run(() => app().run(() => app().make(PerRequest)))).toBe('outer')
  })

  test('everything else still reaches the application', () => {
    const application = new App('/srv/app')
    const scope = application.createScope()
    expect(scope.run(() => app().basePath('config'))).toBe(application.basePath('config'))
    expect(scope.run(() => app().version)).toBe(application.version)
    expect(scope.run(() => app().isBooted())).toBe(false)
    expect(scope.run(() => app())).toBe(scope.run(() => app()))
  })
})

describe('report() and rescue()', () => {
  class Ignored extends Error {}

  /** A handler that reports what shouldReport() lets through, as the Http one does with its dontReport list. */
  function withHandler() {
    const c = boot()
    const reported: unknown[] = []
    c.instance(ExceptionHandler, {
      shouldReport: (error: unknown) => !(error instanceof Ignored),
      report: async (error: unknown) => {
        if (!(error instanceof Ignored)) reported.push(error)
      },
      render: async () => new HttpResponse(null, { status: 500 }),
    } as ExceptionHandler)
    return reported
  }

  test('report() hands the error to the handler, which skips what dontReport lists', async () => {
    const reported = withHandler()
    const failure = new Error('disk full')
    await report(failure)
    await report(new Ignored('expected'))
    expect(reported).toEqual([failure])
  })

  test('report() without a handler writes to the console', async () => {
    boot()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failure = new Error('no handler')
    await report(failure)
    expect(error).toHaveBeenCalledWith(failure)
    error.mockRestore()
  })

  test("rescue() returns the callback's value, sync or async", async () => {
    withHandler()
    expect(await rescue(() => 1)).toBe(1)
    expect(await rescue(async () => 'later')).toBe('later')
  })

  test('rescue() reports a failure and returns the fallback, a value or what a function of the error returns', async () => {
    const reported = withHandler()
    const failure = new Error('boom')
    expect(await rescue(() => { throw failure })).toBeUndefined()
    expect(await rescue(async () => { throw failure }, 'fallback')).toBe('fallback')
    expect(await rescue(() => { throw failure }, (error) => `caught ${(error as Error).message}`)).toBe('caught boom')
    expect(reported).toEqual([failure, failure, failure])
  })

  test('rescue(fn, fallback, false) reports nothing; a report callback decides per error', async () => {
    const reported = withHandler()
    const quiet = new Error('quiet')
    const loud = new Error('loud')
    expect(await rescue(() => { throw quiet }, 0, false)).toBe(0)
    await rescue(() => { throw quiet }, 0, (error) => error === loud)
    await rescue(() => { throw loud }, 0, (error) => error === loud)
    expect(reported).toEqual([loud])
  })
})
