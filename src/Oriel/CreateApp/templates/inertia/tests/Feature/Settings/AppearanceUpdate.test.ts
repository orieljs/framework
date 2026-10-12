import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('the appearance page is displayed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/appearance')).assertOk().assertInertia((page) => page.component('Settings/Appearance').where('appearance', 'system'))
})

test('it shows the appearance the cookie holds', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).withUnencryptedCookie('appearance', 'dark').get('/settings/appearance')).assertInertia((page) => page.where('appearance', 'dark'))
})

test('guests are redirected to the login page', async () => {
  ;(await t.get('/settings/appearance')).assertRedirect('/login')
})
