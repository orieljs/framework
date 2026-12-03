import { spawn as spawnProcess, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import type { QueueManager } from '@orieljs/contracts'
import { QueueError } from './errors'

/** `queue:listen` options (Laravel's ListenerOptions). Seconds unless noted. */
export interface ListenerOptions {
  name: string
  /** Passed on to each `queue:work`: seconds before a failed job is retried. */
  backoff: number | number[] | string
  /** MB of V8 heap, passed on to each `queue:work`; the listener also stops once its own heap reaches it. */
  memory: number
  /** Seconds a process may run before the listener kills it, also passed on as the job's timeout. 0 disables it. */
  timeout: number
  /** Passed on to each `queue:work`: seconds it sleeps when no job is available. */
  sleep: number
  /** Passed on to each `queue:work` as `--tries`. */
  maxTries: number
  /** Seconds to rest between processes. */
  rest: number
  /** Stop once every listed queue is empty (not in Laravel's queue:listen; queue:work has it). */
  stopWhenEmpty: boolean
  /** Passed on to each `queue:work` as `--force`: work even while the app is down. */
  force?: boolean
}

export const defaultListenerOptions = (): ListenerOptions => ({
  name: 'default',
  backoff: 0,
  memory: 512,
  timeout: 60,
  sleep: 3,
  maxTries: 1,
  rest: 0,
  stopWhenEmpty: false,
  force: false,
})

/** node:child_process's spawn(), replaceable in tests. */
export type SpawnWorker = (command: string, args: string[], options: SpawnOptions) => ChildProcess

/** Receives each line a worker process prints, from its stdout ('out') or its stderr ('err'). */
export type ListenerOutput = (type: 'out' | 'err', line: string) => void

export interface ListenerConfig {
  /** The folder the processes run in: the app's base path (Laravel's commandPath). */
  commandPath: string
  /** The app's CLI: this process's runtime, its flags and its script by default (`node oriel`, `bun oriel`). */
  runtime?: { command: string; args: string[] }
  output?: ListenerOutput
  spawn?: SpawnWorker
}

/** Splits a stream's chunks into lines; end() passes on a last line that had no newline. */
function lineSplitter(emit: (line: string) => void) {
  let rest = ''
  return {
    push(chunk: string): void {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) emit(line.endsWith('\r') ? line.slice(0, -1) : line)
    },
    end(): void {
      if (rest !== '') emit(rest)
      rest = ''
    },
  }
}

function currentRuntime(): { command: string; args: string[] } {
  const script = process.argv[1]
  if (script === undefined) throw new QueueError("queue:listen can't tell which script started this process, so it can't start workers.")
  return { command: process.execPath, args: [...process.execArgv, script] }
}

/**
 * Laravel's Illuminate\Queue\Listener: runs `queue:work --once` in a new process, again and again, so every job runs
 * in a fresh process and code changes apply to the next job without a restart. Each process's output is passed on
 * line by line. Unlike Laravel's, it also passes `--timeout` on (Laravel's processes keep the 60-second default), a
 * process that outlives `--timeout` is killed and reported while the listener carries on (Laravel's throws), and a
 * stop signal is passed to the running process before the listener returns.
 */
export class Listener {
  static readonly EXIT_SUCCESS = 0

  private shouldQuit = false
  private child: ChildProcess | undefined
  private resting: AbortController | undefined

  constructor(
    private readonly manager: QueueManager,
    private readonly config: ListenerConfig,
  ) {}

  /** Runs until stopped, the queue is empty (with stopWhenEmpty) or the memory limit is reached. Returns the exit code. */
  async listen(connection: string, queue: string, options: ListenerOptions): Promise<number> {
    const stopListening = this.listenForSignals()
    try {
      const command = this.makeCommand(connection, queue, options)
      while (!this.shouldQuit) {
        if (options.stopWhenEmpty && (await this.isEmpty(connection, queue))) break
        if (this.shouldQuit) break
        await this.runProcess(command, options.timeout)
        if (this.shouldQuit || this.memoryExceeded(options.memory)) break
        if (options.rest > 0) await this.rest(options.rest)
      }
      return Listener.EXIT_SUCCESS
    } finally {
      stopListening()
    }
  }

  /** Laravel's createCommand(): the runtime, the CLI script and `queue:work <connection> --once …`, plus `--timeout`. */
  makeCommand(connection: string, queue: string, options: ListenerOptions): string[] {
    const { command, args } = this.config.runtime ?? currentRuntime()
    const backoff = Array.isArray(options.backoff) ? options.backoff.join(',') : String(options.backoff)
    return [
      command,
      ...args,
      'queue:work',
      connection,
      '--once',
      `--name=${options.name}`,
      `--queue=${queue}`,
      `--backoff=${backoff}`,
      `--memory=${options.memory}`,
      `--sleep=${options.sleep}`,
      `--tries=${options.maxTries}`,
      `--timeout=${options.timeout}`,
      ...(options.force === true ? ['--force'] : []),
    ]
  }

  /** Stops after the running process, which gets the same signal (SIGTERM/SIGINT/SIGQUIT call this). */
  stop(signal: NodeJS.Signals = 'SIGTERM'): void {
    this.shouldQuit = true
    this.child?.kill(signal)
    this.resting?.abort()
  }

  memoryExceeded(limitMb: number): boolean {
    return limitMb > 0 && process.memoryUsage().heapUsed / 1024 / 1024 >= limitMb
  }

  private listenForSignals(): () => void {
    const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGQUIT']
    const handlers = signals.map((signal) => [signal, () => this.stop(signal)] as const)
    for (const [signal, handler] of handlers) process.on(signal, handler)
    return () => {
      for (const [signal, handler] of handlers) process.off(signal, handler)
    }
  }

  private async isEmpty(connection: string, queue: string): Promise<boolean> {
    const queues = this.manager.connection(connection)
    for (const name of queue.split(',')) if ((await queues.size(name.trim())) > 0) return false
    return true
  }

  private runProcess([command, ...args]: string[], timeout: number): Promise<void> {
    const output = this.config.output ?? (() => {})
    return new Promise((resolve, reject) => {
      const child = (this.config.spawn ?? spawnProcess)(command!, args, { cwd: this.config.commandPath, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      const stdout = lineSplitter((line) => output('out', line))
      const stderr = lineSplitter((line) => output('err', line))
      // Decoded as UTF-8 by the streams, so a character split across two chunks arrives whole.
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => stdout.push(chunk))
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => stderr.push(chunk))
      const timer =
        timeout > 0
          ? setTimeout(() => {
              output('err', `The process "${[command, ...args].join(' ')}" exceeded the timeout of ${timeout} seconds.`)
              child.kill('SIGKILL')
            }, timeout * 1000)
          : undefined
      let settled = false
      const settle = (): boolean => {
        if (settled) return false
        settled = true
        clearTimeout(timer)
        this.child = undefined
        stdout.end()
        stderr.end()
        return true
      }
      child.once('error', (error) => settle() && reject(error))
      child.once('close', () => settle() && resolve())
    })
  }

  private async rest(seconds: number): Promise<void> {
    this.resting = new AbortController()
    try {
      await sleep(seconds * 1000, undefined, { signal: this.resting.signal })
    } catch {
      // aborted by stop()
    } finally {
      this.resting = undefined
    }
  }
}
