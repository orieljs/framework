import cluster, { type Worker } from 'node:cluster'
import { availableParallelism } from 'node:os'
import { endProcess } from '@orieljs/support'
import { HttpServerError } from '../errors'
import { claimPort } from '../watch/port'
import { displayHost, type ResolvedServeOptions, type Runtime, type RunningServer } from './types'

/** `serve({ workers })`: 'auto' is one process per core; otherwise a whole number of 1 or more. */
export function resolveWorkers(value: number | 'auto' | undefined): number {
  if (value === undefined) return 1
  if (value === 'auto') return availableParallelism()
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value
  throw new HttpServerError('workers is a whole number of 1 or more, or "auto".')
}

/** A worker that lived this long before dying is replaced at once, and its death doesn't count as a quick one. */
const LONG_LIVED_MS = 10_000

/** How long to wait before replacing a dead worker: 0, then 1 s, 2 s, 4 s … up to 30 s for quick deaths in a row. */
export function restartDelay(quickDeaths: number): number {
  return quickDeaths <= 0 ? 0 : Math.min(1000 * 2 ** (quickDeaths - 1), 30_000)
}

/** What a worker sends the primary once it listens. */
interface Listening {
  type: 'oriel:listening'
  url: string
}

const isListening = (message: unknown): message is Listening =>
  typeof message === 'object' && message !== null && (message as Listening).type === 'oriel:listening'

/** Whether this process is one of `serve({ workers })`'s workers. */
export const isServeWorker = (workers: number): boolean => workers > 1 && cluster.isWorker

/** The port a worker listens on: the one its primary chose, when it chose one. */
export const workerPort = (port: number): number => (process.env.ORIEL_SERVE_PORT ? Number(process.env.ORIEL_SERVE_PORT) : port)

/** A worker tells its primary that it listens, at `url`. */
export function announceListening(url: string): void {
  process.send?.({ type: 'oriel:listening', url } satisfies Listening)
}

/**
 * The `node:cluster` primary of `serve({ workers })`: it neither boots the app nor listens. It forks the workers,
 * which run the same entry with the same arguments, and resolves once the first listens. A worker that dies is
 * replaced after `restartDelay()`; one that dies before any listened ends serving (the promise rejects). close(), or
 * SIGINT/SIGTERM, stops the restarts and sends every worker SIGTERM (each drains as one process does), SIGKILL to any
 * left 5 s after the shutdown timeout.
 */
export async function servePrimary(options: ResolvedServeOptions, runtime: Runtime): Promise<RunningServer> {
  const env: Record<string, string> = {}
  // Node's workers share the primary's socket, so port 0 is one port for all; Bun's each listen with reusePort, so
  // the primary picks the free port they share.
  if (runtime === 'bun' && options.port === 0) env.ORIEL_SERVE_PORT = String(await claimPort(options.hostname, 0))

  const born = new Map<Worker, number>()
  let listenedUrl: string | undefined
  let stopping = false
  let restarting = 0
  let quickDeaths = 0
  let firstListen!: { resolve: (url: string) => void; reject: (error: Error) => void }
  const listening = new Promise<string>((resolve, reject) => (firstListen = { resolve, reject }))
  let markClosed!: () => void
  const closed = new Promise<void>((resolve) => (markClosed = resolve))
  let allExited: (() => void) | undefined

  const fork = () => {
    const worker = cluster.fork(env)
    born.set(worker, Date.now())
    worker.on('message', (message: unknown) => {
      if (!isListening(message) || listenedUrl !== undefined) return
      listenedUrl = message.url
      firstListen.resolve(message.url)
    })
  }

  const signalAll = (signal: NodeJS.Signals) => {
    for (const worker of born.keys()) {
      try {
        worker.process.kill(signal)
      } catch {
        // Already gone.
      }
    }
  }

  /** SIGTERM to every worker, SIGKILL to any left after `graceMs`; resolves once all have exited. */
  const stopWorkers = async (graceMs: number) => {
    stopping = true
    if (born.size > 0) {
      const exited = new Promise<void>((resolve) => (allExited = resolve))
      signalAll('SIGTERM')
      const force = setTimeout(() => signalAll('SIGKILL'), graceMs)
      await exited
      clearTimeout(force)
    }
  }

  const finish = () => {
    cluster.off('exit', onExit)
    markClosed()
  }

  function onExit(worker: Worker, code: number | null, signal: string | null): void {
    const started = born.get(worker)
    if (started === undefined) return
    born.delete(worker)
    if (stopping) {
      if (born.size === 0) allExited?.()
      return
    }
    const crashed = code !== 0 || signal !== null
    if (listenedUrl === undefined && crashed) {
      // A port in use, or an app that fails at boot, fails in every worker alike: stop rather than loop.
      void stopWorkers(1000).then(() => {
        finish()
        firstListen.reject(new HttpServerError(`A worker exited before it could listen (${code !== null ? `exit code ${code}` : `signal ${signal}`}).`))
      })
      return
    }
    if (!crashed) {
      // Stopped on its own (its own SIGTERM): not replaced. Once none is left, serving is over.
      if (born.size === 0 && restarting === 0) finish()
      return
    }
    quickDeaths = Date.now() - started >= LONG_LIVED_MS ? 0 : quickDeaths + 1
    restarting++
    setTimeout(() => {
      restarting--
      if (!stopping) fork()
    }, restartDelay(quickDeaths))
  }

  cluster.on('exit', onExit)
  for (let i = 0; i < options.workers; i++) fork()

  const url = await listening
  const port = Number(new URL(url).port)
  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      await stopWorkers(options.shutdownTimeout + 5000)
      finish()
    })())
  if (options.signals) {
    const onSignal = () => void close().then(() => endProcess(0))
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
    void closed.then(() => {
      process.off('SIGINT', onSignal)
      process.off('SIGTERM', onSignal)
    })
  }

  return {
    runtime,
    hostname: options.hostname,
    port,
    url: `http://${displayHost(options.hostname)}:${port}`,
    workers: options.workers,
    close,
    closed,
  }
}
