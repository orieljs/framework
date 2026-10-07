import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
import providers from './providers'

/** Builds the application. Each call returns a fresh app (tests need one per test). */
export function createApplication(): Promise<Application> {
  return Application.configure({ basePath: dirname(import.meta.dirname) })
    .withRouting({ api: 'routes/api.ts', console: 'routes/console.ts', health: '/up' })
    .withExceptions((exceptions) => {
      // Errors are JSON under /api, whatever the client's Accept header.
      exceptions.shouldRenderJsonWhen((request) => request.is('api/*') || request.expectsJson())
    })
    .withProviders(providers)
    .create()
}
