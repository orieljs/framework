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

/** Changes something in the session. */
class Basket extends Component {
  replace() {
    request().session().put('cart', [2])
  }

  render() {
    return '<form></form>'
  }
}

/** Reads the signed-in user, as the kit's profile page does. */
class Profile extends Component {
  name = ''

  async mount() {
    this.name = (await request().user<{ name: string }>())?.name ?? 'guest'
  }

  async logout() {
    await Auth.logout()
  }

  render() {
    return `<p>${this.name}</p>`
  }
}

/** The Live kit's Log out: Auth.logout(), then a new, empty session. */
class Logout extends Component {
  async logout() {
    await Auth.logout()
    await request().session().invalidate()
    request().session().regenerateToken()
  }

  render() {
    return '<button></button>'
  }
}

test('Live.test(): what withSession() put in, an action that empties the session removes for the next request too', async () => {
  t.actingAs(await t.user()).withSession({ cart: [1] })
  const logout = await Live.test(Logout)
  await logout.call('logout')
  ;(await t.get('/session-cart')).assertJson({ cart: null })
})

test('Live.test(): what an action does to the session wins over what an earlier request stored', async () => {
  ;(await t.withSession({ cart: [1] }).get('/session-cart')).assertJson({ cart: [1] })

  const basket = await Live.test(Basket)
  await basket.call('replace')

  ;(await t.get('/session-cart')).assertJson({ cart: [2] })
  ;(await t.get('/session-cart')).assertJson({ cart: [2] })
})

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
