import { inertia, redirect, request, Route } from '@orieljs/framework'
import type { Middleware } from '@orieljs/framework/contracts'
import { isPrecognitive } from '@orieljs/inertia'
import { StoreUserRequest } from '../app/Http/Requests/StoreUserRequest'
import { ran } from '../app/precognitionLog'

/** Answers with a redirect before the action runs, as `guest` does for a signed-in user. */
class SendsHome implements Middleware {
  async handle(): Promise<Response> {
    return new Response(null, { status: 302, headers: { Location: '/' } })
  }
}

Route.get('/', () => inertia('Home')).middleware('precognitive')
Route.post('/users', async () => {
  const data = await StoreUserRequest.validate()
  ran.push(`users:${data.name}`)
  return redirect('/')
}).middleware('precognitive')
Route.post('/inline', async () => {
  const { title } = await request().validate({ title: 'required|string|min:3' })
  ran.push(`inline:${title}`)
  return redirect('/')
}).middleware('precognitive')
Route.post('/careless', () => {
  ran.push('careless')
  return 'done'
}).middleware('precognitive')
Route.get('/search', () => {
  ran.push('search')
  return 'results'
}).middleware('precognitive')
Route.post('/unguarded', async () => {
  await request().validate({ title: 'required' })
  ran.push('unguarded')
  return 'saved'
})
Route.post('/peek', async () => {
  ran.push(`peek:${isPrecognitive(request())}`)
  await request().validate({ title: 'required' })
  return 'peeked'
}).middleware('precognitive')
Route.post('/guests', async () => {
  await request().validate({ title: 'required' })
  ran.push('guests')
  return 'joined'
}).middleware('precognitive', SendsHome)
Route.post('/orders', async () => {
  await request().validate({ title: 'required', 'items.0.name': 'required', 'items.1.name': 'required', 'items.*.qty': 'required|integer' })
  ran.push('orders')
  return 'ordered'
}).middleware('precognitive')
Route.post('/line-items', async () => {
  await request().validate({ title: 'required', 'items.*.name': 'required' })
  ran.push('line-items')
  return 'added'
}).middleware('precognitive')
