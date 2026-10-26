import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, defaultProviders, ServiceProvider } from '@orieljs/framework'
import { afterEach, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

test('defaultProviders() follows the ruled order', () => {
  expect(defaultProviders().map((p) => p.name)).toEqual([
    'PipelineServiceProvider', 'EncryptionServiceProvider', 'CookieServiceProvider', 'SessionServiceProvider',
    'HashingServiceProvider', 'LogServiceProvider', 'EventServiceProvider', 'CacheServiceProvider',
    'FilesystemServiceProvider', 'DatabaseServiceProvider', 'QueueServiceProvider', 'BusServiceProvider',
    'MailServiceProvider', 'NotificationsServiceProvider', 'ValidationServiceProvider', 'AuthServiceProvider',
    'ViewServiceProvider', 'InertiaServiceProvider', 'LiveServiceProvider', 'RoutingServiceProvider', 'HttpServiceProvider',
    'ConsoleServiceProvider', 'IdeServiceProvider', 'VercelServiceProvider',
  ])
})

test('configure() registers the defaults first, then the app providers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-framework-'))
  dirs.push(dir)
  class AppServiceProvider extends ServiceProvider {}
  const app = await Application.configure({ basePath: dir }).withProviders([AppServiceProvider]).create()
  const names = app.getProviders().map((p) => p.constructor.name)
  expect(names.at(-1)).toBe('AppServiceProvider')
  expect(names.slice(0, defaultProviders().length)).toEqual(defaultProviders().map((p) => p.name))
})

test('inject(Application) from the framework returns the running app', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-framework-'))
  dirs.push(dir)
  const app = await Application.configure({ basePath: dir }).create()
  expect(app.make(Application)).toBe(app)
})
