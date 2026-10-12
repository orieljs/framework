import type { Application } from '@orieljs/contracts'
import { ConsoleKernel, LogManager } from '@orieljs/contracts'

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

/**
 * What the skeleton's `oriel` entry calls: runConsole(), then exit with the command's exit code. The log files are
 * flushed first, also when the command throws: pino writes asynchronously and process.exit() doesn't wait, so a line
 * logged just before would be lost, and pino's exit hook would throw (on Bun that made the exit code 1).
 */
export async function runConsoleAndExit(
  app: Application,
  argv: string[] = process.argv.slice(2),
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  let code: number
  try {
    code = await runConsole(app, argv)
  } finally {
    await flushLogs(app)
  }
  exit(code)
}

/** Log's LogManager.flush(), when the bound manager has one (it isn't on the contract: PHP writes synchronously). */
async function flushLogs(app: Application): Promise<void> {
  if (!app.bound(LogManager)) return
  await (app.make(LogManager) as LogManager & { flush?(): Promise<void> }).flush?.()
}
