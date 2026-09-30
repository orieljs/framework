import { redirect, request, Route, vite } from '@orieljs/framework'
import { Inertia, inertia } from '@orieljs/inertia'
import { PostController } from '../app/Http/Controllers/PostController'

Route.get('/', () => inertia('Home', { greeting: 'Hello </script>' }))
Route.get('/posts', [PostController, 'index']).name('posts.index')

Route.get('/props', () =>
  inertia('Props', {
    plain: 'value',
    lazy: () => 'resolved',
    always: Inertia.always('always'),
    optional: Inertia.optional(() => 'optional'),
    deferred: Inertia.defer(() => 'deferred'),
    grouped: Inertia.defer(() => 'grouped', 'sidebar'),
    nested: { a: 1, b: { c: 2, d: Inertia.defer(() => 'nested deferred') } },
    'dotted.key': 'dot',
  }),
)

Route.get('/merge', () =>
  inertia('Merge', {
    items: Inertia.merge([1, 2]),
    first: Inertia.merge(['a']).prepend(),
    settings: Inertia.deepMerge({ theme: { dark: true } }),
    users: Inertia.merge([{ id: 1 }]).matchOn('id'),
    feed: Inertia.merge({ data: [1], meta: {} }).append('data', 'id'),
    later: Inertia.defer(() => [3]).merge(),
  }),
)

Route.get('/once', () =>
  inertia('Once', {
    plans: Inertia.once(() => ['basic', 'pro']),
    countries: Inertia.once(() => ['NL']).as('country-list').until(60),
    fresh: Inertia.once(() => 'fresh').fresh(),
  }),
)

/** A stand-in for the Database paginators: Inertia.scroll() reads their page name and position. */
class FakePaginator {
  constructor(private readonly page: number) {}
  getPageName() {
    return 'page'
  }
  currentPage() {
    return this.page
  }
  hasMorePages() {
    return this.page < 3
  }
  toJSON() {
    return { data: [this.page], current_page: this.page }
  }
}
Route.get('/scroll', () => inertia('Scroll', { posts: Inertia.scroll(() => new FakePaginator(Number(request().query('page', '1')))) }))

Route.get('/rescue', () =>
  inertia('Rescue', {
    safe: Inertia.defer(
      () => {
        throw new Error('broken')
      },
      'default',
      { rescue: true },
    ),
  }),
)

/** Each /isolation request marks its arrival here, so the isolation test can hold one open until the other has shared its values. */
const arrivals = new Map<string, { promise: Promise<void>; arrive: () => void }>()
function arrival(name: string) {
  let entry = arrivals.get(name)
  if (entry === undefined) {
    let arrive!: () => void
    const promise = new Promise<void>((resolve) => (arrive = resolve))
    entry = { promise, arrive }
    arrivals.set(name, entry)
  }
  return entry
}
Route.get('/isolation', async () => {
  const who = String(request().query('who'))
  Inertia.share('who', who)
  Inertia.share('auth.user', { name: who })
  vite().useCspNonce(`nonce-${who}`)
  arrival(who).arrive()
  await arrival(String(request().query('other'))).promise
  return inertia('Isolation', { nonce: vite().cspNonce() })
})

Route.get('/flash', () => Inertia.flash('message', 'Saved').back('/'))
Route.get('/flash-render', () => inertia('Home').flash('toast', 'Now'))
Route.get('/clear-history', () => {
  Inertia.clearHistory()
  return redirect('/')
})
Route.get('/encrypted', () => inertia('Home')).middleware('inertia.encrypt')
Route.get('/fragment', () => redirect('/#comments'))
Route.get('/preserve', () => {
  Inertia.preserveFragment()
  return redirect('/')
})
Route.get('/external', () => Inertia.location('https://example.com/pay'))
Route.get('/empty', () => undefined)

Route.post('/posts', async () => {
  await request().validate({ title: 'required', body: 'required|min:5' })
  return redirect('/posts')
})
Route.put('/posts/{post}', () => redirect('/posts'))
Route.patch('/posts/{post}', () => redirect('/posts'))
Route.delete('/posts/{post}', () => redirect('/posts'))
