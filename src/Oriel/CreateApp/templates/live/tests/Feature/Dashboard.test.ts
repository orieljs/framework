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
  const user = await User.factory().create({ name: 'Ann Example' })

  ;(await t.actingAs(user).get('/dashboard'))
    .assertOk()
    .assertViewIs('dashboard')
    .assertSee('Welcome back, Ann')
    .assertSee('<span class="max-sm:sr-only" data-user="first-name">Ann</span>', false)
    .assertSee('<a class="nav-link" href="/dashboard" aria-current="page" o:navigate>', false)
    .assertSee('<a class="nav-link" href="/settings/profile" o:navigate>', false)
})

test('outside the local environment the dashboard has no checklist and no app details', async () => {
  config({ 'app.env': 'production' })
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard'))
    .assertOk()
    .assertSee("You're logged in!")
    .assertDontSee('Get started')
    .assertDontSee('Your app')
    .assertDontSee('Read the docs')
    .assertDontSee('steps done')
    .assertDontSee('data-steps', false)
})

test('in the local environment it shows the checklist and the app details', async () => {
  config({ 'app.env': 'local' })
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard'))
    .assertOk()
    .assertSee('Get started')
    .assertSee('2 of 5 steps done. Each one ticks itself off.')
    .assertSee('<progress class="progress" max="5" value="2" aria-labelledby="getting-started"></progress>', false)
    .assertSee('data-copy="node oriel make:model Post -m"', false)
    .assertSee('data-copy="node oriel test"', false)
    // Each Copy button is followed by its polite live region, empty until something is copied.
    .assertSee('<span class="copy-label">Copy</span></button><span class="sr-only" aria-live="polite"></span>', false)
    .assertSee('<input class="check" id="step-tests" type="checkbox">', false)
    .assertSee('<li class="step" data-done="">', false)
    .assertSee('<span class="step-title">Create your account<span class="sr-only"> (done)</span></span>', false)
    .assertSee('Your app')
    .assertSee('/up is healthy')
    .assertDontSee("You're logged in!")
})
