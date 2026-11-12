import { dirname } from 'node:path'
import { Application, AuthenticateSession, EncryptCookies } from '@orieljs/framework'
import { HandleAppearance } from '../app/Http/Middleware/HandleAppearance'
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
    .withMiddleware((middleware) => {
      // The browser writes the appearance cookie (resources/js/appearance.ts), so it is read as it is.
      EncryptCookies.except('appearance')
      middleware.web({ append: [HandleAppearance, HandleInertiaRequests, AuthenticateSession] })
    })
    .withProviders(providers)
    .create()
}
