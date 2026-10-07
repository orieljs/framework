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
    .assertSee('<span class="ml-auto text-dim">Ann Example</span>', false)
    .assertSee('<a class="nav-link" href="/dashboard" aria-current="page" o:navigate>Dashboard</a>', false)
    .assertSee('<a class="nav-link" href="/settings/profile" o:navigate>Settings</a>', false)
})
