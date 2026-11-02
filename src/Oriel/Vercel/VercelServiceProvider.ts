import { inject } from '@orieljs/container'
import { ConsoleKernel, HttpRequest, Router, type CommandContext } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { buildVercelOutput } from './build'
import { runVercelSchedule, SCHEDULE_PATH } from './cron'

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Registers `oriel vercel:build`, which writes Vercel's build output for the app, and the route Vercel Cron calls. */
export class VercelServiceProvider extends ServiceProvider {
  override boot(): void {
    // No `web` middleware: a cron call has no session or CSRF token; CRON_SECRET guards it.
    if (this.app.bound(Router)) {
      this.app
        .make(Router)
        .get(SCHEDULE_PATH, () => {
          const request = inject(HttpRequest)
          return runVercelSchedule(request.header('authorization'), { trigger: request.header('x-vercel-cron-schedule') })
        })
        .name('vercel.schedule')
    }
    if (!this.app.bound(ConsoleKernel)) return
    const app = this.app
    this.app
      .make(ConsoleKernel)
      .command('vercel:build {--cron= : When Vercel calls the scheduler, as a cron expression (UTC), or false for never}', async function (this: CommandContext) {
        try {
          const option = this.option('cron')
          const cron = typeof option === 'string' && option !== '' ? (option === 'false' ? false : option) : undefined
          const { staticFiles, functionBytes, warnings } = await buildVercelOutput(app, { cron })
          const files = staticFiles === 1 ? '1 static file' : `${staticFiles} static files`
          this.info(`Wrote .vercel/output: ${files}, a function of ${megabytes(functionBytes)}.`)
          for (const warning of warnings) this.warn(warning)
          return 0
        } catch (error) {
          this.error(error instanceof Error ? error.message : String(error))
          return 1
        }
      })
      .purpose("Write Vercel's build output (.vercel/output) for the application")
  }
}
