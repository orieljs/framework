import { config } from '@orieljs/framework'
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

test('outside the local environment the dashboard gets no checklist and no app details', async () => {
  config({ 'app.env': 'production' })
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard')).assertOk().assertInertia((page) => page.component('Dashboard').where('gettingStarted', null))
})

test('in the local environment it gets the checklist and the app details', async () => {
  config({ 'app.env': 'local' })
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard')).assertOk().assertInertia((page) =>
    page
      .component('Dashboard')
      .has('gettingStarted.steps', 5)
      .where('gettingStarted.steps.0.key', 'account')
      .where('gettingStarted.steps.0.done', true)
      .where('gettingStarted.steps.4.command', 'node oriel test')
      .where('gettingStarted.app.environment', 'local')
      .where('gettingStarted.app.health.healthy', true),
  )
})
