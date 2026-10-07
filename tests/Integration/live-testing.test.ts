import { Auth, Component, Live, request } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

/** The Live kit's login, reduced: Auth.attempt(), a new session, a redirect. */
class Login extends Component {
  email = ''
  password = ''

  async login() {
    this.resetErrorBag()
    if (!(await Auth.attempt({ email: this.email, password: this.password }))) {
      this.addError('email', 'These credentials do not match our records.')
      return
    }
    await request().session().regenerate()
    this.redirect('/dashboard')
  }

  render() {
    return '<form></form>'
  }
}

/** Reads the signed-in user, as the kit's profile page does. */
class Profile extends Component {
  name = ''

  mount() {
    this.name = request().user<{ name: string }>()?.name ?? 'guest'
  }

  async logout() {
    await Auth.logout()
  }

  render() {
    return `<p>${this.name}</p>`
  }
}

test('Live.test(): a login made by an action carries on to the next request', async () => {
  await t.user({ email: 'ann@example.com' })
  const login = await Live.test(Login)
  await login.set('email', 'ann@example.com')
  await login.set('password', 'wrong')
  await login.call('login')
  login.assertHasErrors('email')
  await t.assertGuest()
  await login.set('password', 'secret')
  await login.call('login')
  login.assertHasNoErrors().assertRedirect('/dashboard')
  await t.assertAuthenticated()
  ;(await t.get('/dashboard')).assertOk().assertSee('Ann')
})

test('Live.test(): actingAs reaches request().user(), and a logout in an action sticks', async () => {
  t.actingAs(await t.user({ name: 'Bea' }))
  const profile = await Live.test(Profile)
  profile.assertSet('name', 'Bea')
  await profile.call('logout')
  await t.assertGuest()
})
