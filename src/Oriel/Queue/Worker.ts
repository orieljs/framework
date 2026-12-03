import { setTimeout as sleep } from 'node:timers/promises'
import {
  BusDispatcher,
  CacheManager,
  ExceptionHandler,
  type Container,
  type QueueJob,
  type QueueManager,
} from '@orieljs/contracts'
import { MaxAttemptsExceededError, TimeoutExceededError } from './errors'
import { dispatchQueueEvent, JobProcessed, JobProcessing } from './events'
import type { BaseJob } from './jobs/BaseJob'
import { normalizeBackoff } from './payload'

/** `queue:work` options (Laravel's WorkerOptions). Seconds unless noted. */
export interface WorkerOptions {
  name: string
  /** Seconds to wait before retrying a failed job: one number or a per-attempt list. */
  backoff: number | number[] | string
  /**
   * MB of V8 heap in use (`process.memoryUsage().heapUsed`) after which the worker stops (exit 12). 0 disables the
   * check. Defaults to 512, not Laravel's 128: that figure is PHP's, and a Node app on tsx already holds about 115 MB
   * of heap at idle, so 128 stopped a worker after its first job.
   */
  memory: number
  /** Max seconds a job may run. 0 disables it. A job's own `timeout` wins. */
  timeout: number
  /** Seconds to sleep when no job is available. */
  sleep: number
  /** Attempts before a job fails, unless the job sets `tries`. 0 = unlimited. */
  maxTries: number
  stopWhenEmpty: boolean
  /** Stop after this many jobs. 0 = no limit. */
  maxJobs: number
  /** Stop after this many seconds. 0 = no limit. */
  maxTime: number
  /** Seconds to rest between jobs. */
  rest: number
  /** Work even while the app is down for maintenance (Laravel's `--force`). */
  force?: boolean
}

export const defaultWorkerOptions = (): WorkerOptions => ({
  name: 'default',
  backoff: 0,
  memory: 512,
  timeout: 60,
  sleep: 3,
  maxTries: 1,
  stopWhenEmpty: false,
  maxJobs: 0,
  maxTime: 0,
  rest: 0,
  force: false,
})

/** Hooks for output (the queue:work command prints RUNNING / DONE / FAIL lines with them). */
export interface WorkerListener {
  processing?(job: QueueJob): void
  processed?(job: QueueJob, milliseconds: number): void
  failed?(job: QueueJob, error: unknown): void
  exception?(error: unknown, job?: QueueJob): void
}

/** What the worker needs from a popped job: drivers return BaseJob subclasses. */
type WorkableJob = QueueJob & Pick<BaseJob, 'fire' | 'hasFailed' | 'maxTries' | 'retryUntil' | 'backoff' | 'timeout' | 'shouldFailOnTimeout' | 'resolveName'>

interface FlushesAfterResponse {
  flushAfterResponse?(): Promise<void>
}

export const RESTART_CACHE_KEY = 'oriel:queue:restart'

/** Stands for a restart flag that couldn't be read because the cache failed. */
const UNREAD: unique symbol = Symbol('unread')

/**
 * Laravel's Illuminate\Queue\Worker: pops jobs, runs each in a fresh container scope, applies tries / backoff /
 * retryUntil / timeout, and stops on a signal, a restart broadcast, memory, --max-jobs, --max-time or an empty queue.
 * A job's error never crashes the loop (spec §7): it's reported and the job is released or failed. Nor does an
 * unhandled rejection leaked from a job's handle(): it's reported the same way, and the job (if not already failed)
 * is failed with it.
 */
export class Worker {
  static readonly EXIT_SUCCESS = 0
  static readonly EXIT_ERROR = 1
  static readonly EXIT_MEMORY_LIMIT = 12

  shouldQuit = false
  private timedOut = false
  private sleeping: AbortController | undefined
  private currentJob: QueueJob | undefined
  /** F2: the promise handling the most recently leaked unhandled rejection, awaited by process() before it decides
   *  whether the job succeeded, so failing it is never racing the "processed" event. */
  private pendingRejection: Promise<void> | undefined
  /** Laravel's $lastRestart: the restart flag when the daemon started, or UNREAD while the cache can't be read. */
  private lastRestart: unknown = UNREAD
  /** Whether the last read of the restart flag failed, so an outage is reported once rather than after every job. */
  private restartFlagFailing = false
  /** Whether the last read of maintenance mode failed, so an outage is reported once. */
  private maintenanceFailing = false

  constructor(
    private readonly manager: QueueManager,
    private readonly container: Container,
    private readonly listener: WorkerListener = {},
    /** Whether the app is down for maintenance, as Laravel's `$isDownForMaintenance`. */
    private readonly isDownForMaintenance: () => boolean | Promise<boolean> = () => false,
  ) {}

  /** Runs until a stop condition; returns the exit code. `queue` may be a comma-separated priority list. */
  async daemon(connectionName: string, queue: string, options: WorkerOptions): Promise<number> {
    const stopListening = this.listenForSignals()
    try {
      const startTime = Date.now()
      this.lastRestart = await this.getTimestampOfLastQueueRestart()
      let jobsProcessed = 0
      for (;;) {
        // Laravel's daemonShouldRun()/pauseWorker(): while the app is down, take no job; sleep, then check again.
        if (!(await this.#daemonShouldRun(options))) {
          const status = await this.#pauseWorker(options, startTime, jobsProcessed)
          if (status !== undefined) return status
          continue
        }
        const job = await this.getNextJob(connectionName, queue)
        if (job) {
          jobsProcessed++
          await this.runJob(job, connectionName, options)
          if (options.rest > 0) await this.sleep(options.rest)
        } else if (!options.stopWhenEmpty) {
          await this.sleep(options.sleep)
        }
        const status = await this.stopIfNecessary(options, startTime, jobsProcessed, job)
        if (status !== undefined) return status
      }
    } finally {
      stopListening()
    }
  }

  /**
   * `--once`: processes the next job, or sleeps when there is none. Laravel's runNextJob doesn't listen for stop
   * signals, but spec §7 still binds here: the unhandled-rejection guard (F2) is installed for the duration of the
   * single run, through the same helper listenForSignals() uses, so a leaked rejection fails the job instead of
   * crashing the process. Returns EXIT_ERROR when the job timed out, EXIT_SUCCESS otherwise.
   */
  async runNextJob(connectionName: string, queue: string, options: WorkerOptions): Promise<number> {
    const stopGuarding = this.guardUnhandledRejections()
    try {
      // While the app is down, sleep and take no job, as Laravel's WorkCommand does for --once.
      if (!(await this.#daemonShouldRun(options))) {
        await this.sleep(options.sleep)
        return Worker.EXIT_SUCCESS
      }
      const job = await this.getNextJob(connectionName, queue)
      if (job) await this.runJob(job, connectionName, options)
      else await this.sleep(options.sleep)
      return this.timedOut ? Worker.EXIT_ERROR : Worker.EXIT_SUCCESS
    } finally {
      stopGuarding()
    }
  }

  /** Stops after the current job (SIGTERM/SIGINT/SIGQUIT call this). */
  stop(): void {
    this.shouldQuit = true
    this.sleeping?.abort()
  }

  /** Registers graceful-stop signal handlers and the unhandled-rejection guard; returns a function that removes them. */
  listenForSignals(): () => void {
    const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGQUIT']
    const handler = () => this.stop()
    for (const signal of signals) process.on(signal, handler)
    const stopGuarding = this.guardUnhandledRejections()
    return () => {
      for (const signal of signals) process.off(signal, handler)
      stopGuarding()
    }
  }

  /** F2: installs the process-wide unhandledRejection guard; returns a function that removes it. */
  private guardUnhandledRejections(): () => void {
    const onUnhandledRejection = (error: unknown) => {
      this.pendingRejection = this.handleUnhandledRejection(error)
    }
    process.on('unhandledRejection', onUnhandledRejection)
    return () => process.off('unhandledRejection', onUnhandledRejection)
  }

  /**
   * Processes one job: max-attempts check, fire (with timeout), and failure handling. Dispatches JobProcessing first
   * and JobProcessed once the job has run without failing (BaseJob.fail() dispatches JobFailed).
   */
  async process(connectionName: string, job: QueueJob, options: WorkerOptions): Promise<void> {
    const workable = job as WorkableJob
    const started = Date.now()
    try {
      this.listener.processing?.(job)
      await dispatchQueueEvent(this.container, new JobProcessing(connectionName, job))
      await this.markJobAsFailedIfAlreadyExceedsMaxAttempts(workable, options.maxTries)
      if (job.isDeleted()) return
      await this.fireWithTimeout(workable, options)
      // A leaked unhandled rejection (F2) may have fired while fire() was running; wait for it to finish failing
      // the job before deciding whether it actually succeeded, so "processed" never races "failed" for the same job.
      if (this.pendingRejection) {
        const pending = this.pendingRejection
        this.pendingRejection = undefined
        await pending
      }
      if (!workable.hasFailed()) {
        this.listener.processed?.(job, Date.now() - started)
        await dispatchQueueEvent(this.container, new JobProcessed(connectionName, job))
      }
    } catch (error) {
      await this.handleJobException(workable, options, error)
    }
  }

  async sleep(seconds: number): Promise<void> {
    if (seconds <= 0 || this.shouldQuit) return
    this.sleeping = new AbortController()
    try {
      await sleep(seconds * 1000, undefined, { signal: this.sleeping.signal })
    } catch {
      // aborted by stop()
    } finally {
      this.sleeping = undefined
    }
  }

  /** Runs one job in its own scope. Nothing it throws escapes: an error from the failure handling itself (a failed()
   *  hook, the failed-job provider, a release) is reported like any other, as Laravel's Worker::runJob does. */
  private async runJob(job: QueueJob, connectionName: string, options: WorkerOptions): Promise<void> {
    const scope = this.container.createScope()
    await scope.run(async () => {
      this.currentJob = job
      try {
        await this.process(connectionName, job, options)
      } catch (error) {
        await this.report(error, job)
      } finally {
        this.currentJob = undefined
      }
      try {
        if (scope.bound(BusDispatcher)) await (scope.make(BusDispatcher) as FlushesAfterResponse).flushAfterResponse?.()
      } catch (error) {
        await this.report(error)
      }
    })
  }

  private async getNextJob(connectionName: string, queue: string): Promise<QueueJob | undefined> {
    try {
      const connection = this.manager.connection(connectionName)
      for (const name of queue.split(',')) {
        const job = await connection.pop(name.trim())
        if (job) return job
      }
    } catch (error) {
      await this.report(error)
      await this.sleep(1)
    }
    return undefined
  }

  private async fireWithTimeout(job: WorkableJob, options: WorkerOptions): Promise<void> {
    const timeout = job.timeout() ?? options.timeout
    if (!timeout || timeout <= 0) return job.fire()
    let timer: NodeJS.Timeout | undefined
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutExceededError(job.resolveName())), timeout * 1000)
    })
    try {
      await Promise.race([job.fire(), expired])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Releases or fails the job. The job's error is reported even when handling it throws (runJob reports that too). */
  private async handleJobException(job: WorkableJob, options: WorkerOptions, error: unknown): Promise<void> {
    try {
      if (error instanceof TimeoutExceededError) {
        // Like Laravel's timeout handler: the job stays reserved (retry_after hands it out again), and the worker
        // stops, because the timed-out promise can't be cancelled.
        this.timedOut = true
        await this.markJobAsFailedIfWillExceedMaxAttempts(job, options.maxTries, error)
        if (!job.hasFailed() && job.shouldFailOnTimeout()) await this.failJob(job, error)
      } else {
        try {
          if (!job.hasFailed()) await this.markJobAsFailedIfWillExceedMaxAttempts(job, options.maxTries, error)
        } finally {
          if (!job.isDeleted() && !job.isReleased() && !job.hasFailed()) await job.release(this.calculateBackoff(job, options))
        }
      }
    } finally {
      await this.report(error, job)
    }
  }

  private async markJobAsFailedIfAlreadyExceedsMaxAttempts(job: WorkableJob, maxTries: number): Promise<void> {
    const max = job.maxTries() ?? maxTries
    const retryUntil = job.retryUntil()
    if (retryUntil !== undefined && Date.now() <= retryUntil) return
    if (retryUntil === undefined && (max === 0 || job.attempts() <= max)) return
    const error = new MaxAttemptsExceededError(job.resolveName())
    await this.failJob(job, error)
    throw error
  }

  private async markJobAsFailedIfWillExceedMaxAttempts(job: WorkableJob, maxTries: number, error: unknown): Promise<void> {
    const max = job.maxTries() ?? maxTries
    const retryUntil = job.retryUntil()
    if (retryUntil !== undefined && retryUntil <= Date.now()) return this.failJob(job, error)
    if (retryUntil === undefined && max > 0 && job.attempts() >= max) return this.failJob(job, error)
  }

  private async failJob(job: WorkableJob, error: unknown): Promise<void> {
    if (job.hasFailed()) return
    try {
      await job.fail(error)
    } finally {
      this.listener.failed?.(job, error)
    }
  }

  private calculateBackoff(job: WorkableJob, options: WorkerOptions): number {
    const backoff = job.backoff() ?? normalizeBackoff(options.backoff) ?? [0]
    return backoff[job.attempts() - 1] ?? backoff.at(-1) ?? 0
  }

  /** False while the app is down, unless --force (which reads nothing). A read that throws is reported once and counts as down. */
  async #daemonShouldRun(options: WorkerOptions): Promise<boolean> {
    if (options.force === true) return true
    try {
      const down = await this.isDownForMaintenance()
      this.maintenanceFailing = false
      return !down
    } catch (error) {
      if (!this.maintenanceFailing) await this.report(error)
      this.maintenanceFailing = true
      return false
    }
  }

  /** Laravel's pauseWorker(): sleeps --sleep (1 second when 0), then the usual stop checks. */
  async #pauseWorker(options: WorkerOptions, startTime: number, jobsProcessed: number): Promise<number | undefined> {
    await this.sleep(options.sleep > 0 ? options.sleep : 1)
    return this.stopIfNecessary(options, startTime, jobsProcessed, undefined)
  }

  private async stopIfNecessary(
    options: WorkerOptions,
    startTime: number,
    jobsProcessed: number,
    job: QueueJob | undefined,
  ): Promise<number | undefined> {
    if (this.shouldQuit) return Worker.EXIT_SUCCESS
    if (this.timedOut) return Worker.EXIT_ERROR
    if (this.memoryExceeded(options.memory)) return Worker.EXIT_MEMORY_LIMIT
    if (await this.queueShouldRestart()) return Worker.EXIT_SUCCESS
    if (options.stopWhenEmpty && !job) return Worker.EXIT_SUCCESS
    if (options.maxTime > 0 && Date.now() - startTime >= options.maxTime * 1000) return Worker.EXIT_SUCCESS
    if (options.maxJobs > 0 && jobsProcessed >= options.maxJobs) return Worker.EXIT_SUCCESS
    return undefined
  }

  memoryExceeded(limitMb: number): boolean {
    return limitMb > 0 && process.memoryUsage().heapUsed / 1024 / 1024 >= limitMb
  }

  /**
   * Laravel's queueShouldRestart(), except that a cache that fails doesn't stop the worker: while the flag can't be
   * read the worker keeps going, and when it couldn't be read at start, the first value read becomes the baseline,
   * so a queue:restart broadcast after that still stops it.
   */
  private async queueShouldRestart(): Promise<boolean> {
    const current = await this.getTimestampOfLastQueueRestart()
    if (current === UNREAD) return false
    if (this.lastRestart === UNREAD) {
      this.lastRestart = current
      return false
    }
    return current !== this.lastRestart
  }

  /** The restart flag, or UNREAD when the cache fails (reported once per outage, never thrown). */
  private async getTimestampOfLastQueueRestart(): Promise<unknown> {
    if (!this.container.bound(CacheManager)) return undefined
    try {
      const value = await this.container.make(CacheManager).get(RESTART_CACHE_KEY)
      this.restartFlagFailing = false
      return value
    } catch (error) {
      if (!this.restartFlagFailing) await this.report(error)
      this.restartFlagFailing = true
      return UNREAD
    }
  }

  /** Reports through the ExceptionHandler when bound, and tells the listener. Never throws. */
  private async report(error: unknown, job?: QueueJob): Promise<void> {
    this.listener.exception?.(error, job)
    try {
      if (this.container.bound(ExceptionHandler)) await this.container.make(ExceptionHandler).report(error)
      else if (!this.listener.exception) console.error(error)
    } catch (reportingError) {
      console.error(reportingError)
    }
  }

  /**
   * Spec §7: an unhandled rejection leaked from a job's handle() must not crash the worker. It's reported through
   * the same path as any other job error, and the job currently running — if there is one, and it hasn't already
   * failed — is failed with it, exactly as handleJobException fails a job.
   */
  private async handleUnhandledRejection(error: unknown): Promise<void> {
    const job = this.currentJob as WorkableJob | undefined
    await this.report(error, job)
    try {
      if (job && !job.hasFailed()) await this.failJob(job, error)
    } catch (failingError) {
      await this.report(failingError, job)
    }
  }
}
