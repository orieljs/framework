import { Route } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../app/Models/User'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('the home page shows the welcome view', async () => {
  const response = await t.get('/')
  response.assertOk().assertViewIs('welcome').assertSee('Oriel').assertSee('Documentation')
  const html = String(response.getContent())
  expect(html).toContain('<meta name="viewport"')
  expect(html).not.toMatch(/box-shadow|@import|fonts\.googleapis/)
})

test('without a login route there are no Log in or Register links', async ({ skip }) => {
  const html = String((await t.get('/')).getContent())
  // The starter kits name a login route themselves: the tests below cover their links.
  if (Route.has('login')) skip()
  expect(html).not.toContain('>Log in<')
  expect(html).not.toContain('>Register<')
  expect(html).not.toContain('<header>')
})

test('with login and register routes, guests get Log in and Register links', async () => {
  Route.get('/login', () => 'login').name('login')
  Route.get('/register', () => 'register').name('register')
  ;(await t.get('/')).assertOk().assertSee('<a class="pill ghost" href="/login">Log in</a>', false).assertSee('<a class="pill primary" href="/register">Register</a>', false)
})

test('a signed-in user gets a Dashboard link instead', async () => {
  Route.get('/login', () => 'login').name('login')
  const user = await User.factory().create()
  const html = String((await t.actingAs(user).get('/')).assertOk().getContent())
  expect(html).toContain('<a class="pill primary" href="/dashboard">Dashboard</a>')
  expect(html).not.toContain('>Log in<')
})
