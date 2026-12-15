// An app run like the skeleton's `oriel` entry, with a SQLite database, a cache and sessions. The test copies it to a
// temporary folder, migrates it, and runs `serve --workers=2` on the runtime running the suite.
import cluster from 'node:cluster'
import { Application, runConsoleAndExit, ServiceProvider } from '@orieljs/framework'

/** REPORT_EXIT=1: says so when a process, the primary or a worker, calls process.exit(). */
if (process.env.REPORT_EXIT === '1') {
  const exit = process.exit
  process.exit = ((code?: number) => {
    console.log(`process.exit(${code}) in a ${cluster.isWorker ? 'worker' : 'primary'}`)
    return exit(code)
  }) as typeof exit
}

/** FAIL_BOOT=1: every worker fails as it boots, as an app with a broken provider does. */
class FailingBoot extends ServiceProvider {
  override boot(): void {
    if (process.env.FAIL_BOOT === '1' && cluster.isWorker) throw new Error('The fixture was told to fail at boot.')
  }
}

const app = await Application.configure({ basePath: import.meta.dirname })
  .withRouting({ web: 'routes/web.ts' })
  .withProviders([FailingBoot])
  .create()

await runConsoleAndExit(app)
