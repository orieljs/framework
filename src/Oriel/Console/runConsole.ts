import type { Application } from '@orieljs/contracts'
import { ConsoleKernel } from '@orieljs/contracts'

/**
 * Bootstraps the app for the `oriel` CLI: marks it as running in the console, boots every provider (Console's
 * provider then loads routes/console.ts and app/Console/Commands), runs the command, and terminates the app, so
 * terminating callbacks close the DB pools and other handles that would keep the process alive. `boot()` runs
 * inside the try so a failure while booting still terminates the app. Relies on the process being started through
 * a loader that understands .ts (tsx on Node, native on Bun), like the rest of the skeleton.
 */
export async function runConsole(app: Application, argv: string[] = process.argv.slice(2)): Promise<number> {
  app.setRunningInConsole(true)
  try {
    await app.boot()
    return await app.make(ConsoleKernel).handle(argv)
  } finally {
    await app.terminate()
  }
}

/** What the skeleton's `oriel` entry calls: runConsole(), then exit with the command's exit code. */
export async function runConsoleAndExit(
  app: Application,
  argv: string[] = process.argv.slice(2),
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  exit(await runConsole(app, argv))
}
