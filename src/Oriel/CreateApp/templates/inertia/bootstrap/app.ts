import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
import { HandleInertiaRequests } from '../app/Http/Middleware/HandleInertiaRequests'
import providers from './providers'

/** Builds the application. Each call returns a fresh app (tests need one per test). */
export function createApplication(): Promise<Application> {
  return Application.configure({ basePath: dirname(import.meta.dirname) })
    .withRouting({
      web: ['routes/web.ts', 'routes/settings.ts', 'routes/auth.ts'],
      console: 'routes/console.ts',
      health: '/up',
    })
    .withMiddleware((middleware) => middleware.web({ append: [HandleInertiaRequests] }))
    .withProviders(providers)
    .create()
}
