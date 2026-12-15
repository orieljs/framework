// A two-provider app run like the skeleton's `oriel` entry: the command in routes/console.ts logs, then exits.
import { ConsoleServiceProvider, runConsoleAndExit } from '@orieljs/console'
import { Application } from '@orieljs/foundation'
import { LogServiceProvider } from '@orieljs/log'
import { ServiceProvider } from '@orieljs/support'

/** FAIL_BOOT=1: the app fails as it boots, as one with a broken provider does. */
class FailingBoot extends ServiceProvider {
  override boot(): void {
    if (process.env.FAIL_BOOT === '1') throw new Error('The fixture was told to fail at boot.')
  }
}

const app = await Application.configure({ basePath: import.meta.dirname })
  .withProviders([LogServiceProvider, ConsoleServiceProvider, FailingBoot])
  .withRouting({ console: 'routes/console.ts' })
  .create()

await runConsoleAndExit(app)
