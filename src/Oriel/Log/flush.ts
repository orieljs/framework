import type { Writable } from 'node:stream'
import type pino from 'pino'

/** pino's file and stderr destinations (SonicBoom). */
type Destination = ReturnType<typeof pino.destination>

/**
 * What flush() does for one pino destination, set up as soon as the destination exists so it sees the file open or
 * fail. SonicBoom opens a file asynchronously and holds the lines until then: a process that exits first loses them,
 * and pino's exit hook throws "sonic boom is not ready yet", which Bun turns into exit code 1. The returned function
 * waits for the open, ends the destination, and resolves once everything it held is written and the file is closed.
 * It never rejects (a failure was already reported by the destination's own 'error' listener), and calling it again
 * returns the same promise.
 */
export function destinationCloser(destination: Destination): () => Promise<void> {
  const opened = new Promise<boolean>((resolve) => {
    const onReady = () => {
      destination.off('error', onError)
      resolve(true)
    }
    const onError = () => {
      destination.off('ready', onReady)
      // It never opened, so pino's exit hook would throw on flushSync(); pino itself does this for a broken pipe.
      destination.flushSync = () => {}
      resolve(false)
    }
    destination.once('ready', onReady)
    destination.once('error', onError)
  })
  let closing: Promise<void> | undefined
  const close = async (): Promise<void> => {
    if (!(await opened)) return
    await new Promise<void>((resolve) => {
      destination.once('close', () => resolve())
      destination.once('error', () => resolve())
      destination.end()
    })
  }
  return () => (closing ??= close())
}

/** The same for a Node stream (the daily channel's): ends it and resolves once it has finished. Never rejects. */
export function writableCloser(stream: Writable): () => Promise<void> {
  let closing: Promise<void> | undefined
  const close = () =>
    new Promise<void>((resolve) => {
      if (stream.writableFinished || stream.destroyed) return resolve()
      stream.once('finish', () => resolve())
      stream.once('error', () => resolve())
      stream.end()
    })
  return () => (closing ??= close())
}
