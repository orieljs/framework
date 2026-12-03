import { setTimeout as sleep } from 'node:timers/promises'
import { Cache, request, Route } from '@orieljs/framework'

// Which process answered; a process that exits after answering; a slow answer; a count in the cache; a session write.
Route.get('/pid', () => ({ pid: process.pid }))
Route.get('/exit', () => {
  setTimeout(() => process.exit(1), 50)
  return { pid: process.pid }
})
Route.get('/slow', async () => {
  await sleep(1500)
  return { done: true }
})
Route.get('/reset', async () => ({ reset: await Cache.forever('hits', 0) }))
Route.get('/count', async () => ({ count: await Cache.increment('hits') }))
Route.get('/hits', async () => ({ hits: await Cache.get('hits') }))
Route.get('/session', () => {
  request().session().put('visited', Date.now())
  return { session: request().session().getId() }
})
