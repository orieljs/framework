import { Route } from '@orieljs/routing'

// The test rewrites `version` and reads which process answered and what it read from .env.
Route.get('/', () => ({ version: 'one', pid: process.pid, greeting: process.env.GREETING ?? null }))
