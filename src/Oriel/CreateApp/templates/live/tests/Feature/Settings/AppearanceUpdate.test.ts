import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('the appearance page is displayed, on System for a new app', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/appearance'))
    .assertOk()
    .assertViewIs('settings.appearance')
    .assertSee('Appearance settings')
    .assertSee('<a href="/settings/appearance" aria-current="page" o:navigate>Appearance</a>', false)
    .assertSee('<button type="button" data-appearance="system" aria-pressed="true">System</button>', false)
    .assertSee('<button type="button" data-appearance="dark" aria-pressed="false">Dark</button>', false)
})

test('it shows the appearance the cookie holds', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).withUnencryptedCookie('appearance', 'dark').get('/settings/appearance'))
    .assertOk()
    .assertSee('<button type="button" data-appearance="dark" aria-pressed="true">Dark</button>', false)
    .assertSee('<button type="button" data-appearance="system" aria-pressed="false">System</button>', false)
    .assertSee('<button type="button" data-appearance="dark" aria-pressed="true" aria-label="Dark theme" title="Dark">', false)
    .assertSee('<button type="button" data-appearance="system" aria-pressed="false" aria-label="System theme" title="System">', false)
    .assertSee('<button class="preview" type="button" tabindex="-1" data-appearance="dark" data-current="">', false)
    .assertSee('<button class="preview" type="button" tabindex="-1" data-appearance="system">', false)
})

test('guests are redirected to the login page', async () => {
  ;(await t.get('/settings/appearance')).assertRedirect('/login')
})
