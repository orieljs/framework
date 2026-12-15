import type { Application } from '@orieljs/contracts'
import { ConsoleKernel } from '@orieljs/contracts'
import { endProcess } from '@orieljs/support'
import { commandIndex } from './globalOptions'

/**
 * Bootstraps the app for the `oriel` CLI: marks it as running in the console, boots every provider (Console's
 * provider then loads routes/console.ts and app/Console/Commands), runs the command, and terminates the app, so its
 * terminating callbacks run after the command as they do after a request (closing the DB pools and other handles is
 * app.shutdown()'s job, which runConsoleAndExit() calls). `boot()` runs inside the try so a failure while booting
 * still terminates the app. Relies on the process being started through a loader that understands .ts (tsx on Node,
 * native on Bun), like the rest of the skeleton. `serve` is the exception: as Laravel's `artisan serve` starts a server
 * whose runningInConsole() is false, it boots the app as public/index.ts does, without the console's commands.
 */
export async function runConsole(app: Application, argv: string[] = process.argv.slice(2)): Promise<number> {
  const at = commandIndex(argv)
  app.setRunningInConsole(at === -1 || argv[at] !== 'serve')
  try {
    await app.boot()
    return await app.make(ConsoleKernel).handle(argv)
  } finally {
    await app.terminate()
  }
}

/**
 * What the skeleton's `oriel` entry calls: runConsole(), then exit with the command's exit code. The app is shut down
 * first, also when the command throws: its shutdown callbacks close the database pools and Redis clients and write out
 * the log files (pino writes asynchronously, so a line logged just before could be lost, and pino's exit hook would
 * throw: on Bun that made the exit code 1). An error out of the command (an app that fails as it boots) is printed and
 * exits with 1; an app that listens for uncaught errors, to report them, gets it as Node gives it instead.
 */
export async function runConsoleAndExit(
  app: Application,
  argv: string[] = process.argv.slice(2),
  exit: (code: number) => void = endProcess,
): Promise<void> {
  let code: number
  try {
    code = await runConsole(app, argv)
  } catch (error) {
    await app.shutdown()
    if (process.listenerCount('uncaughtException') > 0 || process.listenerCount('unhandledRejection') > 0) throw error
    console.error(error)
    exit(1)
    return
  }
  await app.shutdown()
  exit(code)
}
