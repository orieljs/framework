import { HttpResponse } from '@orieljs/support'
import { AuthFactory, Encrypter, ExceptionHandler, HttpRequest, Session, UrlGenerator, ViewFactory, type Application, type View } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { encryptCookie } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { FakeEncrypter, KernelTest } from './support/app'
import { FakeAuth, FakeUser, MemorySession } from './support/fakes'

const ann = new FakeUser(1, 'Ann')
const bo = new FakeUser(2, 'Bo')

/** A fake view: renders its name, exposes its data like TsxView.gatherData(); toHtml() is the last render, like TsxView's. */
function fakeView(name: string, data: Record<string, unknown> = {}): View {
  let html: string | undefined
  return {
    name,
    with: () => fakeView(name, data),
    render: async () => (html = `<p>${name}</p>`),
    toHtml: () => {
      if (html === undefined) throw new Error('not rendered yet')
      return html
    },
    gatherData: () => data,
  } as unknown as View
}

class AppTest extends KernelTest {
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    app.scoped(Session, () => new MemorySession())
    app.singleton(AuthFactory, () => new FakeAuth(new Map([[1, ann], [2, bo]])))
    // Like Auth's provider: the class key resolves to the same singleton (inject(AuthManager)).
    app.singleton(FakeAuth, (container) => container.make(AuthFactory) as FakeAuth)
    app.instance(Encrypter, new FakeEncrypter())
    app.instance(ViewFactory, { make: fakeView, exists: () => true, share() {}, composer() {}, renderToString: async () => '' })
    app.instance(ExceptionHandler, {
      report: async () => {},
      shouldReport: () => true,
      render: async (_request: unknown, error: unknown) => new HttpResponse(`handled: ${(error as Error).message}`, { status: 500 }),
    })
    app.instance(UrlGenerator, {
      to: (path: string) => `http://oriel.test/${path.replace(/^\//, '')}`,
      route: (name: string, parameters?: unknown) => `http://oriel.test/${name.replace('.', '/')}${parameters === undefined ? '' : `/${String(parameters)}`}`,
      asset: (path: string) => path,
      current: () => '',
      previous: () => '',
      hasRoute: () => true,
      signedRoute: () => '',
      temporarySignedRoute: () => '',
      hasValidSignature: () => false,
    })
    const scope = () => currentContainer()!
    // StartSession-like wrapper: every route runs with a started session that is saved afterwards.
    const withSession = (handler: (session: Session) => Response | Promise<HttpResponse | Response>) => async () => {
      const session = scope().make(Session)
      await session.start()
      const response = await handler(session)
      await session.save()
      return response
    }
    this.kernel
      .on('POST', '/login', withSession(async () => {
        await (scope().make(AuthFactory).guard() as unknown as { login(u: FakeUser): Promise<void> }).login(ann)
        return new Response(null, { status: 302, headers: { Location: '/home' } })
      }))
      .on('POST', '/logout', withSession(async () => {
        await (scope().make(AuthFactory).guard() as unknown as { logout(): Promise<void> }).logout()
        return new Response(null, { status: 302, headers: { Location: '/' } })
      }))
      .on('GET', '/me', withSession(async () => {
        const user = await scope().make(AuthFactory).guard().user<FakeUser>()
        const requestUser = await scope().make(HttpRequest).user<FakeUser>()
        return Response.json({ user: user?.name ?? null, requestUser: requestUser?.name ?? null })
      }))
      .on('GET', '/api/me', withSession(async () => Response.json({ user: (await scope().make(AuthFactory).guard('api').user<FakeUser>())?.name ?? null })))
      .on('GET', '/me-by-class', withSession(async () => Response.json({ user: (await scope().make(FakeAuth).guard().user<FakeUser>())?.name ?? null })))
      .on('POST', '/posts', withSession((session) => {
        session.flash('errors', { default: { title: ['The title field is required.'], body: ['The body must be at least 10 characters.'] } })
        session.flashInput({ title: '', body: 'short' })
        return new Response(null, { status: 302, headers: { Location: session.previousUrl() ?? '/' } })
      }))
      .on('POST', '/api/posts', () => Response.json({ message: 'The title field is required.', errors: { title: ['The title field is required.'] } }, { status: 422 }))
      .on('POST', '/ok', withSession((session) => {
        session.flash('status', 'Saved!')
        return new Response(null, { status: 302, headers: { Location: '/' } })
      }))
      .on('GET', '/session', withSession((session) => Response.json(session.all())))
      .on('GET', '/cookie', () => {
        const headers = new Headers()
        headers.append('Set-Cookie', `theme=${encodeURIComponent(encryptCookie(new FakeEncrypter(), 'theme', 'dark'))}; Path=/`)
        headers.append('Set-Cookie', 'plain=yes; Path=/')
        headers.append('Set-Cookie', 'old=; Max-Age=0; Path=/')
        return new Response('', { headers })
      })
      .on('GET', '/posts', () => scope().make(ViewFactory).make('posts.index', { posts: ['a', 'b'], meta: { total: 2 } }).render().then((html) => new Response(html)))
      .on('GET', '/posts-and-mail', async () => {
        // The page view is made first, then a mailable renders its own view before the page is rendered.
        const page = scope().make(ViewFactory).make('posts.index', { posts: [] })
        await scope().make(ViewFactory).make('emails.welcome').render()
        return new Response(await page.render())
      })
      .on('GET', '/boom', () => {
        throw new Error('database is down')
      })
      .on('POST', '/redirect-route', () => new Response(null, { status: 302, headers: { Location: 'http://oriel.test/posts/show/5' } }))
  }
}

const t = AppTest.boot()

describe('session', () => {
  test('the session is carried from one request to the next, like Laravel\'s per-test store', async () => {
    await t.post('/login')
    ;(await t.get('/me')).assertJson({ user: 'Ann' })
    await t.assertAuthenticated()
    await t.assertAuthenticatedAs(ann)
  })

  test('each test starts as a guest with an empty session', async () => {
    ;(await t.get('/me')).assertJson({ user: null })
    await t.assertGuest()
  })

  test('withSession() seeds data; from() sets the previous URL used by redirect back', async () => {
    const response = await t.withSession({ cart: [1, 2] }).from('/posts/create').post('/posts', { title: '' })
    response.assertRedirect('/posts/create')
    ;(await t.get('/session')).assertJsonPath('cart', [1, 2])
    t.flushSession()
    ;(await t.get('/session')).assertJsonMissingPath('cart')
  })

  test('from() sets the previous URL for the next request only', async () => {
    ;(await t.from('/posts/create').post('/posts')).assertRedirect('/posts/create')
    // Later requests keep whatever previous URL the session holds by then, like StartSession storing it.
    t.withSession({ _previous: { url: '/posts/edit' } })
    ;(await t.post('/posts')).assertRedirect('/posts/edit')
  })

  test('assertSessionHas / HasAll / Missing', async () => {
    const response = await t.withSession({ count: 3 }).post('/ok')
    response.assertSessionHas('status').assertSessionHas('status', 'Saved!').assertSessionHas('count', (v: number) => v === 3)
    response.assertSessionHas(['status', 'count']).assertSessionHas({ status: 'Saved!' }).assertSessionHasAll({ count: 3 })
    response.assertSessionMissing('nope').assertSessionMissing('status', 'Other')
    expect(() => response.assertSessionHas('nope')).toThrow('Session is missing expected key [nope].')
    expect(() => response.assertSessionHas('status', 'Nope')).toThrow('Session value for [status] does not match.')
    expect(() => response.assertSessionMissing('status')).toThrow('Session has unexpected key [status].')
  })
})

describe('validation errors', () => {
  test('assertSessionHasErrors with keys, exact messages, formats and bags', async () => {
    const response = await t.post('/posts')
    response.assertSessionHasErrors().assertSessionHasErrors('title').assertSessionHasErrors(['title', 'body'])
    response.assertSessionHasErrors({ title: 'The title field is required.' })
    response.assertSessionHasErrors({ title: '<b>The title field is required.</b>' }, '<b>:message</b>')
    response.assertSessionHasErrors({ title: 'The title field is required. / The title field is required.' }, ':message / :message')
    response.assertSessionHasInput('body', 'short').assertSessionHasInput(['title'])
    expect(() => response.assertSessionHasErrors('email')).toThrow('Session missing error: email')
    expect(() => response.assertSessionHasErrors({ title: 'required' })).toThrow('does not include message "required"')
    expect(() => response.assertSessionHasErrorsIn('login', ['title'])).toThrow('Session missing error: title')
    expect(() => response.assertSessionHasNoErrors()).toThrow('Session has unexpected errors')
    response.assertSessionDoesntHaveErrors('email')
    expect(() => response.assertSessionDoesntHaveErrors('title')).toThrow('Session has unexpected error: title')
  })

  test('assertInvalid/assertValid read the session for HTML and the body for JSON (message fragments)', async () => {
    const html = await t.post('/posts')
    html.assertInvalid('title').assertInvalid({ body: 'at least 10' }).assertValid('email')
    expect(() => html.assertValid()).toThrow('Session has unexpected errors')
    expect(() => html.assertInvalid({ title: 'must be unique' })).toThrow('[title] => [must be unique]')

    const json = await t.postJson('/api/posts')
    json.assertUnprocessable().assertInvalid({ title: 'required' }).assertJsonValidationErrors('title').assertValid('body')
    json.assertJsonMissingValidationErrors('body')
    expect(() => json.assertJsonValidationErrors('body')).toThrow('Failed to find a validation error in the response for key: [body]')
    expect(() => json.assertValid()).toThrow('Found unexpected validation error(s) for [title]')

    const ok = await t.post('/ok')
    ok.assertValid().assertSessionHasNoErrors()
  })

  test('the errors are still readable on the next request\'s response, then gone', async () => {
    await t.post('/posts')
    ;(await t.get('/session')).assertJsonPath('errors.default.title.0', 'The title field is required.')
    ;(await t.get('/session')).assertJsonMissingPath('errors')
  })
})

describe('actingAs', () => {
  test('the user reaches the request\'s guard and request.user(), on every following request', async () => {
    t.actingAs(bo)
    ;(await t.get('/me')).assertJson({ user: 'Bo', requestUser: 'Bo' })
    ;(await t.get('/me')).assertJson({ user: 'Bo' })
    await t.assertAuthenticatedAs(bo)
    await expect(t.assertAuthenticatedAs(ann)).rejects.toThrow('is not who was expected')
  })

  test('code resolving the AuthManager class (not the token) sees the actingAs user too', async () => {
    t.actingAs(bo)
    ;(await t.get('/me-by-class')).assertJson({ user: 'Bo' })
  })

  test('actingAs(user, guard) authenticates that guard and makes it the default', async () => {
    t.be(ann, 'api')
    ;(await t.get('/api/me')).assertJson({ user: 'Ann' })
    ;(await t.get('/me')).assertJson({ user: 'Ann' }) // default guard is now api
    await t.assertAuthenticated('api')
    await expect(t.assertGuest('api')).rejects.toThrow('The user is authenticated')
  })

  test('a logout in a request ends actingAs, like Laravel', async () => {
    t.actingAs(ann)
    ;(await t.post('/logout')).assertRedirect('/')
    await t.assertGuest()
    ;(await t.get('/me')).assertJson({ user: null, requestUser: null })
  })

  test('the actingAs default guard is applied again after a full logout', async () => {
    t.actingAs(ann, 'admin')
    ;(await t.post('/logout')).assertRedirect('/')
    await t.assertGuest('admin')
    // /login logs in the request's default guard: it is still admin, not the config default.
    await t.post('/login')
    await t.assertAuthenticatedAs(ann, 'admin')
  })

  test('a login as someone else in a request replaces the actingAs user', async () => {
    t.actingAs(bo)
    await t.post('/login')
    await t.assertAuthenticatedAs(ann)
    ;(await t.get('/me')).assertJson({ user: 'Ann' })
  })
})

describe('cookies, views, redirects and exceptions', () => {
  test('cookie assertions decrypt like EncryptCookies', async () => {
    const response = await t.get('/cookie')
    response.assertCookie('theme').assertCookie('theme', 'dark').assertPlainCookie('plain', 'yes').assertCookieExpired('old').assertCookieNotExpired('plain').assertCookieMissing('nope')
    expect(() => response.assertCookie('theme', 'light')).toThrow('Cookie [theme] was found, but value [dark] does not match [light].')
    expect(() => response.assertCookie('missing')).toThrow('Cookie [missing] not present on response.')
    expect(response.getCookie('plain')?.path).toBe('/')
  })

  test('assertViewIs / assertViewHas / viewData read the view the route made', async () => {
    const response = await t.get('/posts')
    response.assertOk().assertViewIs('posts.index').assertViewHas('posts').assertViewHas('posts', ['a', 'b']).assertViewHas('meta.total', 2)
    response.assertViewHas('posts', (posts: string[]) => posts.length === 2).assertViewHasAll(['posts', 'meta']).assertViewHasAll({ 'meta.total': 2 }).assertViewMissing('user')
    expect(response.viewData('posts')).toEqual(['a', 'b'])
    expect(() => response.assertViewIs('home')).toThrow('response view [posts.index] is [home]')
    expect(() => response.assertViewHas('user')).toThrow('the view has key [user]')
    const notAView = await t.get('/me')
    expect(() => notAView.assertViewIs('posts.index')).toThrow('The response is not a view.')
  })

  test('a mail view made in the same request is not the response view', async () => {
    const response = await t.get('/posts-and-mail')
    response.assertViewIs('posts.index').assertViewHas('posts', [])
  })

  test('assertRedirectToRoute uses the app\'s UrlGenerator', async () => {
    const response = await t.post('/redirect-route')
    response.assertRedirectToRoute('posts.show', 5)
    expect(() => response.assertRedirectToRoute('posts.edit', 5)).toThrow('equals [http://oriel.test/posts/edit/5]')
  })

  test('the rendered exception is recorded and shown when a status assertion fails', async () => {
    const response = await t.get('/boom')
    response.assertInternalServerError().assertSee('handled: database is down')
    expect(response.exception).toBeInstanceOf(Error)
    expect(() => response.assertOk()).toThrow('The following exception occurred during the request')
  })

  test('withoutExceptionHandling() lets the error escape from the request', async () => {
    await expect(t.withoutExceptionHandling().get('/boom')).rejects.toThrow('database is down')
    t.withExceptionHandling()
    ;(await t.get('/boom')).assertStatus(500)
  })
})
