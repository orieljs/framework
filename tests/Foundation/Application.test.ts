import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  Application as ApplicationToken, ClassRegistry as ClassRegistryToken, ConfigRepository, Container as ContainerToken, HttpKernel, token,
  MiddlewareCallbacks, Router,
} from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application, ProviderBootError, ProviderRegisterError } from '@orieljs/foundation'
import { HttpServiceProvider } from '@orieljs/http'
import { BaseRouter } from '@orieljs/routing'
import { ServiceProvider, HttpResponse } from '@orieljs/support'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => { Container.setInstance(undefined); delete process.env.APP_ENV })

const make = () => new Application('/srv/app')

describe('container integration', () => {
  test('bind/singleton/scoped work on the application and never become providers', () => {
    const app = make()
    const A = token<number>('Test.A')
    const B = token<{ n: number }>('Test.B')
    const C = token<{ n: number }>('Test.C')
    app.bind(A, () => 1)
    app.singleton(B, () => ({ n: 2 }))
    app.scoped(C, () => ({ n: 3 }))
    expect(app.make(A)).toBe(1)
    expect(app.make(B)).toBe(app.make(B))
    const scope = app.createScope()
    expect(scope.make(C)).toBe(scope.make(C))
    expect(app.getProviders()).toEqual([])
  })

  test('singleton factories are lazy and receive the container', () => {
    const app = make()
    const B = token<{ c: unknown }>('Test.B')
    let calls = 0
    app.singleton(B, (c) => { calls++; return { c } })
    expect(calls).toBe(0)
    expect(app.make(B).c).toBe(app)
    expect(calls).toBe(1)
  })
})

describe('paths + environment', () => {
  test('Laravel directory layout', () => {
    const app = make()
    expect(app.basePath()).toBe('/srv/app')
    expect(app.basePath('x.ts')).toBe(join('/srv/app', 'x.ts'))
    expect(app.appPath('Models')).toBe(join('/srv/app', 'app', 'Models'))
    expect(app.bootstrapPath()).toBe(join('/srv/app', 'bootstrap'))
    expect(app.configPath('app.ts')).toBe(join('/srv/app', 'config', 'app.ts'))
    expect(app.databasePath()).toBe(join('/srv/app', 'database'))
    expect(app.publicPath()).toBe(join('/srv/app', 'public'))
    expect(app.resourcePath('views')).toBe(join('/srv/app', 'resources', 'views'))
    expect(app.storagePath('logs')).toBe(join('/srv/app', 'storage', 'logs'))
  })

  test('environment comes from config app.env, then APP_ENV, then production', () => {
    const app = make()
    expect(app.environment()).toBe('production')
    process.env.APP_ENV = 'staging'
    expect(app.environment()).toBe('staging')
    app.instance(ConfigRepository, new Repository({ app: { env: 'local' } }))
    expect(app.environment()).toBe('local')
    expect(app.environment('production', 'loc*')).toBe(true)
    expect(app.isLocal()).toBe(true)
    expect(app.isProduction()).toBe(false)
    expect(app.runningUnitTests()).toBe(false)
  })
})

describe('base bindings', () => {
  test('binds itself, becomes the global container, and provides a ClassRegistry singleton', () => {
    const app = make()
    expect(app.make(ApplicationToken)).toBe(app)
    expect(Container.getInstance()).toBe(app)
    expect(app.make(ClassRegistryToken)).toBe(app.make(ClassRegistryToken))
  })

  test('scopes are plain containers that still resolve the application', () => {
    const app = make()
    const scope = app.createScope()
    expect(scope).not.toBeInstanceOf(Application)
    expect(scope.run(() => inject(ApplicationToken))).toBe(app)
  })

  test('the Application class resolves to the app itself and never builds a second app', () => {
    const app = make()
    expect(app.make(Application)).toBe(app)
    expect(Container.getInstance()).toBe(app)
    const scope = app.createScope()
    expect(scope.run(() => inject(Application))).toBe(app)
    expect(Container.getInstance()).toBe(app)
  })

  test('the Container class and token resolve to the current container', () => {
    const app = make()
    const scope = app.createScope()
    expect(app.make(Container)).toBe(app)
    expect(app.make(ContainerToken)).toBe(app)
    expect(scope.run(() => inject(Container))).toBe(scope)
    expect(scope.run(() => inject(ContainerToken))).toBe(scope)
    expect(Container.getInstance()).toBe(app)
  })
})

describe('provider lifecycle', () => {
  test('every provider registers before any boots; callbacks run in order', async () => {
    const log: string[] = []
    class A extends ServiceProvider {
      override register() { log.push('A.register') }
      override async boot() { log.push('A.boot') }
    }
    class B extends ServiceProvider {
      override register() { log.push('B.register') }
      override boot() { log.push('B.boot') }
    }
    const app = make()
    app.booting(() => void log.push('booting'))
    app.booted(() => void log.push('booted'))
    await app.register(A)
    await app.register(B)
    await app.boot()
    expect(log).toEqual(['A.register', 'B.register', 'booting', 'A.boot', 'B.boot', 'booted'])
    expect(app.isBooted()).toBe(true)
  })

  test('register() is idempotent per class and returns the first instance', async () => {
    let count = 0
    class A extends ServiceProvider { override register() { count++ } }
    const app = make()
    const first = await app.register(A)
    expect(await app.register(A)).toBe(first)
    expect(await app.register(new A(app))).toBe(first)
    expect(count).toBe(1)
    expect(app.getProviders()).toEqual([first])
  })

  test('providers registered after boot are booted immediately (Review Focus #4)', async () => {
    let booted = false
    class Late extends ServiceProvider { override boot() { booted = true } }
    const app = make()
    await app.boot()
    await app.register(Late)
    expect(booted).toBe(true)
  })

  test('providers registered during boot are booted too', async () => {
    let innerBooted = false
    class Inner extends ServiceProvider { override boot() { innerBooted = true } }
    class Outer extends ServiceProvider { override async boot() { await this.app.register(Inner) } }
    const app = make()
    await app.register(Outer)
    await app.boot()
    expect(innerBooted).toBe(true)
  })

  test('a failing boot names the provider and keeps the cause (Review Focus #4)', async () => {
    const cause = new Error('redis down')
    class CacheServiceProvider extends ServiceProvider { override boot() { throw cause } }
    const app = make()
    await app.register(CacheServiceProvider)
    const error = await app.boot().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderBootError)
    expect((error as ProviderBootError).message).toBe('Service provider [CacheServiceProvider] failed to boot: redis down')
    expect((error as ProviderBootError).provider).toBe('CacheServiceProvider')
    expect((error as ProviderBootError).cause).toBe(cause)
  })

  test('a failing register names the provider and keeps the cause', async () => {
    const cause = new Error('missing config')
    class MailServiceProvider extends ServiceProvider { override register() { throw cause } }
    const app = make()
    const error = await app.register(MailServiceProvider).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderRegisterError)
    expect((error as ProviderRegisterError).name).toBe('ProviderRegisterError')
    expect((error as ProviderRegisterError).message).toBe('Service provider [MailServiceProvider] failed to register: missing config')
    expect((error as ProviderRegisterError).provider).toBe('MailServiceProvider')
    expect((error as ProviderRegisterError).cause).toBe(cause)
    expect(app.getProviders()).toEqual([])
  })

  test('concurrent boot() calls boot once', async () => {
    let boots = 0
    class A extends ServiceProvider { override async boot() { boots++; await new Promise((r) => setTimeout(r, 5)) } }
    const app = make()
    await app.register(A)
    await Promise.all([app.boot(), app.boot()])
    expect(boots).toBe(1)
  })
})

describe('handle + terminate', () => {
  test('handle() boots lazily and runs the kernel in a fresh scope', async () => {
    const app = make()
    const seen: unknown[] = []
    app.singleton(HttpKernel, () => ({
      handle: async () => { seen.push(inject(ApplicationToken)); return new Response('ok') },
      handleSource: async () => new HttpResponse('ok'),
    }))
    const res = await app.handle(new Request('http://localhost/'))
    expect(await res.text()).toBe('ok')
    expect(app.isBooted()).toBe(true)
    expect(seen).toEqual([app])
  })

  test('handle() without a kernel explains what is missing', async () => {
    await expect(make().handle(new Request('http://localhost/'))).rejects.toThrow(/Http\.Kernel/)
  })

  test('terminate() runs terminating callbacks in order', async () => {
    const log: number[] = []
    const app = make()
    app.terminating(() => void log.push(1))
    app.terminating(async () => void log.push(2))
    await app.terminate()
    expect(log).toEqual([1, 2])
  })
})

test('the application version matches the framework package', async () => {
  const { version } = JSON.parse(readFileSync('src/Oriel/Framework/package.json', 'utf8'))
  expect(new Application(process.cwd()).version).toBe(version)
})

test('a booted() callback registered while the booted callbacks run, runs once, after the one that registered it', async () => {
  const app = new Application('/tmp/oriel-app')
  const log: string[] = []
  app.booted((booted) => {
    log.push('outer')
    booted.booted(() => void log.push('inner'))
  })
  await app.boot()
  expect(log).toEqual(['outer', 'inner'])
  app.booted(() => void log.push('after boot'))
  expect(log).toEqual(['outer', 'inner', 'after boot'])
})

test('withMiddleware() callbacks apply once when a booted() callback registers the Http provider', async () => {
  const app = new Application('/tmp/oriel-app')
  app.instance(ConfigRepository, new Repository({}))
  app.instance(Router, new BaseRouter(app))
  let applied = 0
  app.instance(MiddlewareCallbacks, [() => void applied++])
  app.booted(async (booted) => void (await booted.register(HttpServiceProvider)))
  await app.boot()
  expect(applied).toBe(1)
})
