import { AuthenticateSession, Component, Hash, Live, request } from '@orieljs/framework'
import { Router } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { beforeEach, test } from 'vitest'
import { User } from './fixtures/app/app/Models/User'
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

/** A settings page that saves the new password on a user it loaded itself, not on request().user(). */
class ChangePasswordOnAFreshModel extends Component {
  async change() {
    const id = (await request().user<User>())!.getAuthIdentifier()
    const fresh = await User.find(id)
    await fresh!.update({ password: await Hash.make('a-new-password') })
  }

  render() {
    return '<form></form>'
  }
}

/** A "last seen" step: saves a column on a user loaded without its password, mid-request. */
class TouchLastSeen extends Component {
  async touch() {
    const id = (await request().user<User>())!.getAuthIdentifier()
    const partial = await User.query().select('id', 'remember_token').find(id)
    await partial!.forceFill({ remember_token: 'seen' }).save()
    return (await request().user<User>())!.getAttribute('email')
  }

  render() {
    return '<p></p>'
  }
}

/** The test case's cookie jar, so a test can keep two browsers' sessions apart. */
const jar = () => (t as unknown as { http: { cookies: Map<string, unknown> } }).http.cookies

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

test('a password saved through User.find() keeps this session signed in', async () => {
  await signIn()

  const component = await Live.test(ChangePasswordOnAFreshModel)
  await component.call('change')

  ;(await t.get('/dashboard')).assertOk()
  await t.assertAuthenticated()
})

test('a password saved through User.find() still ends the other session', async () => {
  await signIn()
  const otherBrowser = new Map(jar())
  jar().clear()
  ;(await t.post('/login', { email: 'ann@example.com', password: 'secret' })).assertRedirect('/dashboard')

  const component = await Live.test(ChangePasswordOnAFreshModel)
  await component.call('change')
  ;(await t.get('/dashboard')).assertOk()

  jar().clear()
  for (const [name, cookie] of otherBrowser) jar().set(name, cookie)
  ;(await t.get('/dashboard')).assertRedirect('/login')
})

test('a save of a partly loaded user leaves request().user() as it was', async () => {
  await signIn()
  const component = await Live.test(TouchLastSeen)
  await component.call('touch')
  component.assertReturned('ann@example.com')
  ;(await t.get('/dashboard')).assertOk()
})
