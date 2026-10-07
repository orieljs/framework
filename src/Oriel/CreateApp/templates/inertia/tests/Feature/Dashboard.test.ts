import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../app/Models/User'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('guests are redirected to the login page', async () => {
  ;(await t.get('/dashboard')).assertRedirect('/login')
})

test('authenticated users can visit the dashboard', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard')).assertOk().assertInertia((page) => page.component('Dashboard').where('auth.user.id', user.id))
})
