import { join } from 'node:path'
import { ConfigRepository, Session, ViewFactory } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { csrfField, Factory, methodField, View, view, ViewServiceProvider } from '@orieljs/view'
import { afterEach, describe, expect, test } from 'vitest'

const base = join(import.meta.dirname, 'fixtures/app')
const fixtureViews = join(import.meta.dirname, 'fixtures/views')

async function makeApp(config: Record<string, unknown> = {}): Promise<Application> {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository(config))
  await app.register(ViewServiceProvider)
  await app.boot()
  return app
}

afterEach(() => Container.setInstance(undefined))

describe('ViewServiceProvider', () => {
  test('binds one Factory reading resources/views, and merges the view config', async () => {
    const app = await makeApp()
    expect(app.make(ViewFactory)).toBeInstanceOf(Factory)
    expect(app.make(ViewFactory)).toBe(app.make(ViewFactory))
    expect(app.make(ConfigRepository).get('view.paths')).toEqual([app.resourcePath('views')])
    expect(await app.make(ViewFactory).make('home', { user: 'Ann' }).render()).toBe('<p>Hi Ann</p>')
  })

  test('the app\'s view.paths wins over the default', async () => {
    const app = await makeApp({ view: { paths: [fixtureViews] } })
    expect(app.make(ViewFactory).exists('welcome')).toBe(true)
    expect(app.make(ViewFactory).exists('home')).toBe(false)
  })
})

describe('helpers and facade', () => {
  test('view() returns the factory, view(name, data) a View', async () => {
    const app = await makeApp()
    expect(view()).toBe(app.make(ViewFactory))
    expect(await view('home', { user: 'Bo' }).render()).toBe('<p>Hi Bo</p>')
  })

  test('the View facade proxies the bound factory', async () => {
    await makeApp()
    View.share('user', 'shared')
    expect(View.exists('home')).toBe(true)
    expect(await View.make('home').render()).toBe('<p>Hi shared</p>')
    expect(View.first(['nope', 'home']).name).toBe('home')
  })

  test('csrfField() uses the current scope\'s session token; methodField() spoofs the verb', async () => {
    const app = await makeApp()
    const scope = app.createScope()
    scope.instance(Session, { token: () => 'abc"123' } as unknown as Session)
    expect(scope.run(() => csrfField().toHtml())).toBe('<input type="hidden" name="_token" value="abc&quot;123" autocomplete="off">')
    expect(methodField('put').toHtml()).toBe('<input type="hidden" name="_method" value="PUT">')
  })
})
