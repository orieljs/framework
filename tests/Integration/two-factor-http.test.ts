import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { redirect, request, Route, Schema, TWO_FACTOR_COLUMNS_MIGRATION, TwoFactor, TwoFactorCode } from '@orieljs/framework'
import { ConfigRepository } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })
const folder = join(import.meta.dirname, '.tmp-app-two-factor')
const migration = join(folder, '2026_11_02_000000_add_two_factor_columns_to_users_table.ts')
let codes: string[]

beforeAll(() => {
  mkdirSync(folder, { recursive: true })
  writeFileSync(migration, TWO_FACTOR_COLUMNS_MIGRATION)
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

beforeEach(async () => {
  codes = []
  t.app.make(ConfigRepository).set('auth.two_factor', { enabled: true })
  // The migration two-factor:install writes, run on the refreshed database.
  const { default: AddColumns } = (await import(pathToFileURL(migration).href)) as { default: new () => { up(): Promise<void> } }
  await t.app.run(() => new AddColumns().up())
  // The emailed code, caught on the real mail path (the fixture's log mailer).
  TwoFactorCode.toMailUsing((_user, code) => {
    codes.push(code)
    return { subject: 'Your sign-in code', lines: [`Your sign-in code is ${code}.`] }
  })
  // A login controller as the docs show it, and the challenge page's routes.
  t.app.run(() => {
    Route.post('/two-factor/login', async () => {
      const result = await TwoFactor.attempt(request().only('email', 'password'))
      if (result === 'challenge') return redirect('/two-factor-challenge')
      return redirect(result === 'authenticated' ? '/dashboard' : '/login-form')
    }).middleware('web')
    Route.get('/two-factor-challenge', async () => `Code sent to ${(await TwoFactor.challenge())!.email}`).middleware(['web', 'two-factor.challenge'])
    Route.post('/two-factor-challenge', async () =>
      redirect((await TwoFactor.verify(String(request().input('code')))) ? '/dashboard' : '/two-factor-challenge'),
    ).middleware(['web', 'two-factor.challenge'])
  })
})
afterEach(() => TwoFactorCode.toMailUsing(undefined))

test('the columns migration adds the four columns on SQLite', async () => {
  for (const column of ['two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at', 'two_factor_method']) {
    expect(await t.app.run(() => Schema.hasColumn('users', column)), column).toBe(true)
  }
})

test('a login goes password → emailed code → dashboard, and the dashboard is refused in between', async () => {
  await t.user({ email: 'ann@example.com' })
  ;(await t.post('/two-factor/login', { email: 'ann@example.com', password: 'secret' })).assertRedirect('/two-factor-challenge')
  ;(await t.get('/dashboard')).assertRedirect('/login')
  ;(await t.get('/two-factor-challenge')).assertOk().assertSee('a***@example.com')
  expect(codes).toHaveLength(1)
  const wrong = codes[0] === '000000' ? '111111' : '000000'
  ;(await t.post('/two-factor-challenge', { code: wrong })).assertRedirect('/two-factor-challenge')
  ;(await t.post('/two-factor-challenge', { code: codes[0] })).assertRedirect('/dashboard')
  ;(await t.get('/dashboard')).assertOk().assertSee('Ann')
  ;(await t.get('/two-factor-challenge')).assertRedirect('/login')
})

test('once the pending login has ended, the challenge sends the browser to log in and keeps the page it asked for', async () => {
  await t.user({ email: 'ann@example.com' })
  ;(await t.get('/dashboard')).assertRedirect('/login').assertSessionHas('url.intended', '/dashboard')
  ;(await t.post('/two-factor/login', { email: 'ann@example.com', password: 'secret' })).assertRedirect('/two-factor-challenge')
  t.travel(11).minutes() // past pending_ttl (600 s)

  ;(await t.get('/two-factor-challenge')).assertRedirect('/login').assertSessionHas('url.intended', '/dashboard')
  ;(await t.getJson('/two-factor-challenge')).assertUnauthorized().assertJson({ message: 'Log in first.' })
})
