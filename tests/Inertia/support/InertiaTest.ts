import { join } from 'node:path'
import { Application, defaultProviders } from '@orieljs/framework'
import { InertiaServiceProvider } from '@orieljs/inertia'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach } from 'vitest'
import { HandleInertiaRequests } from '../fixtures/app/app/Http/Middleware/HandleInertiaRequests'

export const FIXTURE = join(import.meta.dirname, '..', 'fixtures', 'app')

/** The Inertia test headers for a visit from a page with `version`. */
export const inertiaHeaders = (version = '', extra: Record<string, string> = {}): Record<string, string> => ({
  'X-Inertia': 'true',
  'X-Requested-With': 'XMLHttpRequest',
  Accept: 'text/html, application/xhtml+xml',
  ...(version === '' ? {} : { 'X-Inertia-Version': version }),
  ...extra,
})

/** The fixture app: every framework provider, Inertia (until it is a default provider) and HandleInertiaRequests on `web`. */
export class InertiaTest extends TestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication() {
    const inertia = defaultProviders().includes(InertiaServiceProvider) ? [] : [InertiaServiceProvider]
    return Application.configure({ basePath: FIXTURE })
      .withRouting({ web: 'routes/web.ts' })
      .withMiddleware((middleware) => middleware.web({ append: [HandleInertiaRequests] }))
      .withProviders(inertia)
      .create()
  }
}
