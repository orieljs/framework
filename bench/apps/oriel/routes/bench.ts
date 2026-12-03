import { request, response, Route } from '@orieljs/framework'
import { Item } from '../app/Models/Item'

/** `?id=` when given (the checks), else a random row. */
const id = (): number => Number(request().query('id')) || 1 + Math.floor(Math.random() * 10_000)

Route.get('/plaintext', () => response('Hello, World!', 200, { 'Content-Type': 'text/plain' }))
Route.get('/json', () => response().json({ message: 'Hello, World!' }))
Route.get('/db', async () => response().json(await Item.find(id())))
