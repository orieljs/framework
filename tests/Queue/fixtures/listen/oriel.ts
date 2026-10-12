// The app's `oriel` entry: the database queue on the SQLite file the test names, and the queue commands.
import { ConsoleServiceProvider, runConsoleAndExit } from '@orieljs/console'
import { DatabaseServiceProvider } from '@orieljs/database'
import { Application } from '@orieljs/foundation'
import { LogServiceProvider } from '@orieljs/log'
import { QueueServiceProvider } from '@orieljs/queue'

const app = await Application.configure({ basePath: import.meta.dirname })
  .withProviders([LogServiceProvider, ConsoleServiceProvider, DatabaseServiceProvider, QueueServiceProvider])
  .create()

await runConsoleAndExit(app)
