import { AuthenticateSession, Component, Hash, Live, request } from '@orieljs/framework'
import { Router } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { beforeEach, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

beforeEach(() => {
  t.app.make(Router).pushMiddlewareToGroup('web', AuthenticateSession)
})

/** The kit's password page, reduced: it changes the signed-in user's password. */
class ChangePassword extends Component {
  async change() {
    const user = await request().user<{ update(attributes: Record<string, unknown>): Promise<unknown> }>()
    await user!.update({ password: await Hash.make('a-new-password') })
  }

  render() {
    return '<form></form>'
  }
}

async function signIn() {
  const user = await t.user({ email: 'ann@example.com' })
  ;(await t.post('/login', { email: 'ann@example.com', password: 'secret' })).assertRedirect('/dashboard')
  ;(await t.get('/dashboard')).assertOk()
  return user
}

test('a password changed elsewhere signs this session out, through the real stack', async () => {
  const user = await signIn()

  await user.forceFill({ password: await Hash.make('changed-elsewhere') }).save()

  ;(await t.get('/dashboard')).assertRedirect('/login')
  await t.assertGuest()
})

test('after a Live test changes the password, the next request stays signed in', async () => {
  await signIn()

  const component = await Live.test(ChangePassword)
  await component.call('change')

  ;(await t.get('/dashboard')).assertOk()
  await t.assertAuthenticated()
})
