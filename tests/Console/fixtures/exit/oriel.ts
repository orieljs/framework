// A two-provider app run like the skeleton's `oriel` entry: the command in routes/console.ts logs, then exits.
import { ConsoleServiceProvider, runConsoleAndExit } from '@orieljs/console'
import { Application } from '@orieljs/foundation'
import { LogServiceProvider } from '@orieljs/log'

const app = await Application.configure({ basePath: import.meta.dirname })
  .withProviders([LogServiceProvider, ConsoleServiceProvider])
  .withRouting({ console: 'routes/console.ts' })
  .create()

await runConsoleAndExit(app)
