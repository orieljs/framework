import { Inertia, inertia, redirect, request, Route } from '@orieljs/framework'

let counter = 0

Route.get('/', () => inertia('Conformance/Home', { counter: ++counter, stable: `stable-${counter}` })).name('home')
Route.get('/other', () => inertia('Conformance/Other', { title: 'Other page' })).name('other')
Route.get('/deferred', () => inertia('Conformance/Deferred', { slow: Inertia.defer(async () => 'loaded') })).name('deferred')
Route.get('/form', () => inertia('Conformance/Form')).name('form')
Route.post('/form', async () => {
  const data = await request().validate({ title: 'required|string|min:3' })
  Inertia.flash('saved', data.title)
  return redirect('/')
}).name('form.store')
Route.put('/items/{item}', () => redirect('/other')).name('items.update')
Route.get('/precognition', () => inertia('Conformance/Precognition')).name('precognition')
Route.post('/precognition', async () => {
  const { title } = await request().validate({ title: 'required|string|min:3' })
  Inertia.flash('saved', title)
  return redirect('/')
})
  .middleware('precognitive')
  .name('precognition.store')

/** Three pages of five items for InfiniteScroll: `?page=` picks one, the scroll metadata tells the client the others. */
Route.get('/scroll', () => {
  const page = Math.min(Math.max(Number(request().query('page', '1')) || 1, 1), 3)
  const items = Array.from({ length: 5 }, (_, index) => ({ id: (page - 1) * 5 + index + 1 }))
  return inertia('Conformance/Scroll', {
    items: Inertia.scroll(() => ({ data: items }), 'data', () => ({
      pageName: 'page',
      previousPage: page > 1 ? page - 1 : null,
      nextPage: page < 3 ? page + 1 : null,
      currentPage: page,
    })),
  })
}).name('scroll')
