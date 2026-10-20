import { inject, request, Route } from '@orieljs/framework'
import { Session } from '@orieljs/framework/contracts'
import type { User } from '../app/Models/User'

Route.get('/ping', () => ({ pong: true }))

// The api group has no session: the default (session) guard finds nobody and starts none; the token guard reads the bearer token.
Route.get('/me', async () => {
  const user = await request().user<User>()
  const token = await request().user<User>('token')
  const started = (inject(Session) as Session & { isStarted(): boolean }).isStarted()
  return { user: user?.getAttribute('name') ?? null, token: token?.getAttribute('name') ?? null, started }
})

Route.get('/user', () => request().user()).middleware('auth:token')
