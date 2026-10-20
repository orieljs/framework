// An app run like the skeleton's `oriel` entry, with what `serve` needs. The test copies it to a temporary folder,
// edits routes/web.ts and .env there, and runs `serve --watch` on the runtime running the suite.
import { ConsoleServiceProvider, runConsoleAndExit } from '@orieljs/console'
import { Application } from '@orieljs/foundation'
import { HttpServiceProvider } from '@orieljs/http'
import { LogServiceProvider } from '@orieljs/log'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { RoutingServiceProvider } from '@orieljs/routing'

const app = await Application.configure({ basePath: import.meta.dirname })
  .withProviders([PipelineServiceProvider, LogServiceProvider, RoutingServiceProvider, HttpServiceProvider, ConsoleServiceProvider])
  .withRouting({ web: 'routes/web.ts' })
  .create()

await runConsoleAndExit(app)
