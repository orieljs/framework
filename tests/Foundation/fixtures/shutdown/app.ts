// The framework's application, as the skeleton builds it, for the shutdown tests' child processes. A test passes
// SHUTDOWN_MARKER to see the app's own shutdown callback run.
import { appendFileSync } from 'node:fs'
import { Application } from '@orieljs/framework'

export function createApp() {
  return Application.configure({ basePath: import.meta.dirname })
    .withRouting({ api: 'routes/api.ts', console: 'routes/console.ts' })
    .booted((app) => {
      const marker = process.env.SHUTDOWN_MARKER
      if (marker) app.onShutdown(() => appendFileSync(marker, 'shutdown\n'))
    })
    .create()
}
