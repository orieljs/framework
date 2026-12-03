import { request, Route, view } from '@orieljs/framework'
import { Item } from '../app/Models/Item'

Route.get('/', () => view('welcome'))

Route.get('/page', () => {
  const session = request().session()
  const visits = Number(session.get('visits', 0)) + 1
  session.put('visits', visits)
  return view('page', { visits })
})

Route.get('/rows', async () => view('rows', { items: (await Item.orderBy('id').limit(20).get()).all() }))
