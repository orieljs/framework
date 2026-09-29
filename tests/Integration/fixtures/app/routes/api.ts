import { Route } from '@orieljs/framework'

Route.get('/ping', () => ({ pong: true }))
