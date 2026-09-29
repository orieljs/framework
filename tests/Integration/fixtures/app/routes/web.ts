import {
  abort,
  AuthManager,
  inject,
  SessionGuard,
  HttpServerError,
  Auth,
  Cache,
  config,
  Cookie,
  cookie,
  csrfToken,
  redirect,
  request,
  response,
  Route,
  view,
  View,
} from '@orieljs/framework'
import { PostController } from '../app/Http/Controllers/PostController'
import { RecordVisit } from '../app/Jobs/RecordVisit'
import { Post } from '../app/Models/Post'
import { User } from '../app/Models/User'

// Read while this file loads: true only when the app provider's boot() already ran.
const providersBooted = config('fixture.booted') === true

Route.get('/booted-before-routes', () => ({ providersBooted }))

Route.get('/', () => view('home', { name: 'Oriel' }))

Route.get('/login-form', () => ({ token: csrfToken() }))

Route.post('/login', async () => {
  const credentials = { email: request().input<string>('email'), password: request().input<string>('password') }
  if (!(await Auth.attempt(credentials))) abort(401, 'Invalid credentials')
  return redirect('/dashboard')
})

Route.post('/logout', async () => {
  await Auth.logout()
  return redirect('/')
})

Route.get('/dashboard', () => request().user<{ name: string }>()!.name).middleware('auth')

Route.get('/whoami', async () => (await inject(AuthManager).user<User>())?.getAttribute('name') ?? 'guest')

Route.get('/guard', () => (Auth.guard() as SessionGuard).name)

Route.post('/posts', [PostController, 'store']).middleware('auth')
Route.get('/posts/{post}', [PostController, 'show']).middleware('auth').name('posts.show')

Route.get('/cached', () => Cache.remember('posts.count', 60, () => Post.query().count()))

Route.get('/boom', () => {
  throw new HttpServerError('secret detail')
})

Route.get('/abort', () => abort(503, 'Down for maintenance'))

Route.post('/upload', async () => ({ path: await request().file('avatar')!.store('avatars') }))

Route.get('/after-response', () => {
  RecordVisit.dispatchAfterResponse()
  return 'queued'
})

Route.get('/after-visit-queued', () => {
  RecordVisit.dispatch()
  return 'queued'
})

// A plain Response has no withCookie(): the cookie is queued on the jar and added to the response.
Route.get('/cookie', () => {
  Cookie.queue(cookie('flavour', 'mint', 60))
  return response('ok')
})
Route.get('/cookie-redirect', () => redirect('/').withCookie('flavour', 'mint'))

Route.get('/mail-then-json', async () => {
  const html = await View.make('mail.welcome', { name: 'Ann' }).render()
  return { rendered: String(html).includes('Welcome') }
})

Route.get('/mail-then-view', async () => {
  await View.make('mail.welcome', { name: 'Ann' }).render()
  return view('home', { name: 'Oriel' })
})
