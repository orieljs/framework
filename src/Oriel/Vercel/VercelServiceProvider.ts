import { ConsoleKernel, type CommandContext } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { buildVercelOutput } from './build'

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Registers `oriel vercel:build`, which writes Vercel's build output for the app. */
export class VercelServiceProvider extends ServiceProvider {
  override boot(): void {
    if (!this.app.bound(ConsoleKernel)) return
    const app = this.app
    this.app
      .make(ConsoleKernel)
      .command('vercel:build', async function (this: CommandContext) {
        try {
          const { staticFiles, functionBytes, warnings } = await buildVercelOutput(app)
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
