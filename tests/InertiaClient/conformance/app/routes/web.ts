import { Inertia, inertia, redirect, request, Route } from '@orieljs/framework'

let counter = 0

Route.get('/', () => inertia('Conformance/Home', { counter: ++counter, stable: `stable-${counter}` })).name('home')
Route.get('/other', () => inertia('Conformance/Other', { title: 'Other page' })).name('other')
Route.get('/deferred', () => inertia('Conformance/Deferred', { slow: Inertia.defer(async () => 'loaded') })).name('deferred')
Route.get('/form', () => inertia('Conformance/Form')).name('form')
Route.post('/form', async () => {
  const data = await request().validate<{ title: string }>({ title: 'required|min:3' })
  Inertia.flash('saved', data.title)
  return redirect('/')
}).name('form.store')
Route.put('/items/{item}', () => redirect('/other')).name('items.update')
