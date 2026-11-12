import { Component, Cookie, cookie, request } from '@orieljs/framework'
import { Router } from '@orieljs/framework/contracts'
import { Live } from '@orieljs/live'
import { expect, test } from 'vitest'
import { LiveTest } from './support/LiveTest'

const t = LiveTest.boot()

class Theme extends Component {
  theme = ''

  mount() {
    this.theme = request().cookie('theme') ?? 'none'
  }

  remember() {
    Cookie.queue(cookie('seen', '1', 60))
  }

  forget() {
    Cookie.queue(Cookie.forget('seen'))
  }

  nothing() {}

  render() {
    return `<p>${this.theme}</p>`
  }
}

test('a component sees a cookie given with t.withCookie()', async () => {
  t.withCookie('theme', 'dark')

  const component = await Live.test(Theme)

  component.assertSet('theme', 'dark').assertSee('dark')
})

test('a component sees a cookie given unencrypted, and one an earlier response set', async () => {
  t.app.make(Router).get('/set-theme', () => {
    Cookie.queue(cookie('theme', 'from-a-response', 60))
    return new Response('ok')
  }).middleware('web')
  ;(await t.get('/set-theme')).assertOk()
  ;(await Live.test(Theme)).assertSet('theme', 'from-a-response')

  t.withUnencryptedCookie('theme', 'plain')
  ;(await Live.test(Theme)).assertSet('theme', 'plain')
})

test('with no cookie, a component reads none', async () => {
  ;(await Live.test(Theme)).assertSet('theme', 'none')
})

test('component.cookies() lists what the last action queued', async () => {
  const component = await Live.test(Theme)
  expect(component.cookies()).toEqual({})

  await component.call('remember')
  expect(component.cookies()).toEqual({ seen: '1' })

  await component.call('forget')
  expect(component.cookies()).toEqual({ seen: null })

  await component.call('nothing')
  expect(component.cookies()).toEqual({})
})

test('a cookie a Live test queued is sent on the next request, and one it deleted is not', async () => {
  t.app.make(Router).get('/echo-seen', () => new Response(request().cookie('seen') ?? 'none')).middleware('web')

  const component = await Live.test(Theme)
  await component.call('remember')
  ;(await t.get('/echo-seen')).assertSee('1')

  await component.call('forget')
  ;(await t.get('/echo-seen')).assertSee('none')
})
