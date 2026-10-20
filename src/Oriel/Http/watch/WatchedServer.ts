import { spawn as spawnProcess, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { isEnvironmentFile, type FileWatcher } from './files'

/** node:child_process's spawn(), replaceable in tests. */
export type SpawnServer = (command: string, args: string[], options: SpawnOptions) => ChildProcess

export interface WatchedServerOptions {
  /** The server's command line: the runtime, its flags, the CLI script, then `serve --host=… --port=…`. */
  command: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  /** Starts watching: calls back with the changed files (relative to the base path) once they settle. */
  watch(onChange: (files: string[]) => void): FileWatcher
  info(message: string): void
  error(message: string): void
  /** How long a server may take to stop before it is killed, in ms. Default 15000 (serve gives requests 10 s). */
  stopTimeout?: number
  /** The signals that stop it. Default SIGINT, SIGTERM and SIGHUP. */
  signals?: readonly NodeJS.Signals[]
  spawn?: SpawnServer
}

interface Running {
  child: ChildProcess
  /** Resolves once the process has exited (or could not start). */
  exited: Promise<void>
  /** This side asked it to stop: its exit is not reported. */
  stopping: boolean
  /** Killed after stopTimeout (reported once). */
  killed: boolean
}

/**
 * `serve --watch`: runs `serve` in a child process and starts a new one after every change, on the same port. The
 * old server is stopped (SIGTERM, which serve answers by finishing its requests) and has exited before the next one
 * starts, so the port is free. Changes that come during a restart are read by the server it starts. A server that
 * exits by itself (a syntax error, a crash) is reported and the next change starts one, so this process keeps running.
 * SIGINT, SIGTERM and SIGHUP stop the server and end run(); a second one kills the server at once.
 */
export class WatchedServer {
  private running: Running | undefined
  private restarting = false
  private stopping = false
  private finish: (code: number) => void = () => {}

  constructor(private readonly options: WatchedServerOptions) {}

  /** Starts the server and keeps it current until stopped. Resolves 0 once the last server has exited. */
  run(): Promise<number> {
    const done = new Promise<number>((resolve) => (this.finish = resolve))
    const stopListening = this.listenForSignals()
    const watcher = this.options.watch((files) => void this.changed(files))
    this.start()
    return done.finally(() => {
      watcher.close()
      stopListening()
    })
  }

  /** Stops the server and ends run(); called again, kills the server at once. */
  stop(): void {
    if (this.stopping) {
      this.running?.child.kill('SIGKILL')
      return
    }
    this.stopping = true
    void this.stopServer().then(() => this.finish(0))
  }

  private async changed(files: string[]): Promise<void> {
    if (this.stopping || this.restarting || files.length === 0) return
    this.restarting = true
    try {
      this.options.info(
        files.some(isEnvironmentFile) ? 'Environment modified. Restarting server...' : `Application change detected in [${files[0]}]. Restarting server...`,
      )
      await this.stopServer()
      if (!this.stopping) this.start()
    } finally {
      this.restarting = false
    }
  }

  private start(): void {
    const [command, ...args] = this.options.command
    const child = (this.options.spawn ?? spawnProcess)(command!, args, {
      cwd: this.options.cwd,
      env: this.options.env,
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    const running: Running = { child, stopping: false, killed: false, exited: Promise.resolve() }
    running.exited = new Promise<void>((resolve) => {
      let settled = false
      const settle = (report: string) => {
        if (settled) return
        settled = true
        if (this.running === running) this.running = undefined
        if (!running.stopping && !this.stopping) this.options.error(`${report}. Waiting for changes before restarting...`)
        resolve()
      }
      child.once('exit', (code, signal) => settle(signal !== null ? `The server stopped (signal ${signal})` : `The server stopped (exit code ${code})`))
      // 'error' also comes when a signal can't be sent: only a process that never started has ended with it.
      child.once('error', (error) => {
        if (child.pid === undefined) settle(`The server could not start (${error.message})`)
      })
    })
    this.running = running
  }

  /** Sends SIGTERM once and waits for the exit, killing the server after stopTimeout. */
  private async stopServer(): Promise<void> {
    const running = this.running
    if (running === undefined) return
    if (!running.stopping) {
      running.stopping = true
      running.child.kill('SIGTERM')
    }
    const timeout = this.options.stopTimeout ?? 15_000
    const timer = setTimeout(() => {
      if (running.killed) return
      running.killed = true
      this.options.error(`The server did not stop within ${timeout / 1000} seconds and was killed.`)
      running.child.kill('SIGKILL')
    }, timeout)
    try {
      await running.exited
    } finally {
      clearTimeout(timer)
    }
  }

  private listenForSignals(): () => void {
    const signals = this.options.signals ?? (['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    const handler = () => this.stop()
    for (const signal of signals) process.on(signal, handler)
    return () => {
      for (const signal of signals) process.off(signal, handler)
    }
  }
}
