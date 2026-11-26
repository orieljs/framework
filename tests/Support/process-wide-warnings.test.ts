import { ConfigRepository, HttpRequest, LogManager, MiddlewareCallbacks, token, ViewFactory } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Config, Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { app, config, ServiceProvider } from '@orieljs/support'
import { Factory, FileViewFinder, View } from '@orieljs/view'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

const WARNING = 'inside a request changes it for every request, not only this one'
const PerRequest = token<number>('Test.PerRequest')
const A = token<number>('Test.A')
const B = token<number>('Test.B')

function makeApp(env = 'local') {
  const application = new Application('/tmp/oriel-process-wide')
  Container.setInstance(application)
  application.instance(ConfigRepository, new Repository({ app: { env } }))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  /** Runs `fn` as a request does: in a scope with the request bound. */
  const inRequest = <T>(fn: () => T): T => {
    const scope = application.createScope()
    scope.instance(HttpRequest, {} as HttpRequest)
    return scope.run(fn)
  }
  const warnings = () => warn.mock.calls.map(([message]) => String(message))
  return { application, inRequest, warnings }
}

describe('process-wide changes made inside a request', () => {
  test('config({...}) in a request logs one warning in local, and a second write none', () => {
    const { inRequest, warnings } = makeApp()
    inRequest(() => config({ 'app.name': 'First' }))
    inRequest(() => config({ 'app.name': 'Second' }))
    expect(warnings()).toEqual([`config() ${WARNING}: set it in a service provider's boot().`])
  })

  test('config().set() and Config.set() count', () => {
    const first = makeApp()
    first.inRequest(() => config().set('app.name', 'x'))
    expect(first.warnings()).toHaveLength(1)
    vi.restoreAllMocks()
    const second = makeApp()
    second.inRequest(() => Config.set('app.name', 'y'))
    expect(second.warnings()).toHaveLength(1)
  })

  test("app().bind(), singleton() and extend() in a request warn; app().instance() doesn't", () => {
    const { inRequest, warnings } = makeApp()
    inRequest(() => app().instance(PerRequest, 1))
    expect(warnings()).toEqual([])
    inRequest(() => {
      app().bind(A, () => 1)
      app().singleton(B, () => 2)
      app().extend(B, (value) => value)
    })
    expect(warnings()).toEqual([
      `app().bind() ${WARNING}: app().instance() binds for this request.`,
      `app().singleton() ${WARNING}: app().instance() binds for this request.`,
      `app().extend() ${WARNING}: app().instance() binds for this request.`,
    ])
  })

  test('View.share() in a request warns', () => {
    const { application, inRequest, warnings } = makeApp()
    const factory = new Factory(new FileViewFinder([]))
    application.instance(ViewFactory, factory)
    inRequest(() => View.share('team', 'Oriel'))
    expect(warnings()).toEqual([`View.share() ${WARNING}: pass the value to the view.`])
    expect(factory.getShared()).toEqual({ team: 'Oriel' })
  })

  test('through the log when one is bound', () => {
    const { application, inRequest, warnings } = makeApp()
    const logged: string[] = []
    application.instance(LogManager, { warning: (message: string) => void logged.push(message) } as unknown as LogManager)
    inRequest(() => config({ 'app.name': 'x' }))
    expect([logged, warnings()]).toEqual([[`config() ${WARNING}: set it in a service provider's boot().`], []])
  })

  test('nothing outside a request, in production or in testing, nor from mergeConfigFrom() and the withMiddleware() callbacks at boot', async () => {
    const local = makeApp()
    config({ 'app.name': 'boot' })
    app().bind(A, () => 1)
    class Defaults extends ServiceProvider {
      override register(): void {
        this.mergeConfigFrom({ driver: 'file' }, 'things')
      }
    }
    await local.application.register(Defaults)
    local.inRequest(() => void local.application.register(Defaults))
    local.application.instance(MiddlewareCallbacks, [() => config({ 'http.csrf_except': [] })])
    expect(local.warnings()).toEqual([])
    for (const env of ['production', 'testing']) {
      vi.restoreAllMocks()
      const other = makeApp(env)
      other.inRequest(() => {
        config({ 'app.name': env })
        app().bind(B, () => 1)
      })
      expect([env, other.warnings()]).toEqual([env, []])
    }
  })
})
