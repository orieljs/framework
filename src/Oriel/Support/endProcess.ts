/** How long something left open may keep a process that is done. */
const GRACE_MS = 100

const endsByItself = process.versions.bun === undefined && Number(process.versions.node.split('.')[0]) >= 24

/**
 * Ends the process with `code`, once everything it opened is closed. On Node 24 and later it ends by itself rather than
 * through process.exit(), which can wait forever for a thread that is compiling code and waits for the main thread
 * (nodejs/node#67596): the command's output is all there, and the process never ends. Something left open (a timer, a
 * connection) would keep it alive, so after a moment process.exit() ends it all the same, by then with little left to
 * compile. Bun, and Node before 24, which doesn't compile that way, exit at once.
 */
export function endProcess(code: number): void {
  if (!endsByItself) process.exit(code)
  // An entry still awaiting something ends with 13, whatever process.exitCode says; left unset, 'exit' is told.
  process.exitCode = code === 0 ? undefined : code
  process.once('exit', (actual) => {
    if (code === 0 && actual === 13) process.exit(0)
  })
  // A worker of `serve --workers` is done, but its channel to the primary stays open.
  process.channel?.unref()
  const now = () => process.exit(code)
  // Work the command left behind ends with it, as with process.exit(): its late failure isn't the command's, so this
  // comes before an app's own listeners.
  process.prependOnceListener('uncaughtException', now)
  process.prependOnceListener('unhandledRejection', now)
  setTimeout(now, GRACE_MS).unref()
}
