import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
import providers from './providers'

/** The skeleton's, plus routes/bench.ts in the `api` group without its prefix: the routes that run without a session. */
export function createApplication(): Promise<Application> {
  return Application.configure({ basePath: dirname(import.meta.dirname) })
    .withRouting({ web: 'routes/web.ts', api: 'routes/bench.ts', apiPrefix: '', console: 'routes/console.ts', health: '/up' })
    .withProviders(providers)
    .create()
}
