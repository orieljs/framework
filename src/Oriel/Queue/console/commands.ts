import {
  CacheManager,
  ClassRegistry,
  ConfigRepository,
  FailedJobProvider,
  MaintenanceMode,
  QueueManager,
  type Application,
  type CommandContext,
  type ConsoleKernel,
  type Container,
  type FailedJob,
  type QueueJob,
} from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { formatTimestamp } from '../failed/DatabaseFailedJobProvider'
import { defaultListenerOptions, Listener, type ListenerOptions, type SpawnWorker } from '../Listener'
import { optionalString, restoreJob, type QueueJobPayload } from '../payload'
import { defaultWorkerOptions, RESTART_CACHE_KEY, Worker, type WorkerOptions } from '../Worker'
import { registerAppClasses } from './discoverJobs'

export interface QueueCommandContext {
  app: Pick<Application, 'isProduction' | 'appPath' | 'basePath'>
  container: Container
  /** How queue:listen starts its processes (node:child_process's spawn by default). */
  spawn?: SpawnWorker
}

const text = (value: unknown): string | undefined => optionalString(value) || undefined
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : text(value) ? [String(value)] : [])
const number = (value: unknown, fallback: number): number => {
  const parsed = Number(value)
  return value === undefined || value === null || value === '' || Number.isNaN(parsed) ? fallback : parsed
}

/** The class of a thrown value (never its message): `TimeoutExceededError`, or `string` for a thrown string. */
const errorClass = (error: unknown): string =>
  error instanceof Error ? error.constructor.name || error.name : error === null ? 'null' : typeof error === 'object' ? error.constructor?.name || 'object' : typeof error

function localTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** The line queue:work and queue:listen start with. */
export function processingMessage(queue: string): string {
  return `Processing jobs from the [${queue}] ${Str.plural('queue', queue.split(',').length)}.`
}

/** Laravel's queue:listen options from the parsed command options. */
export function listenerOptionsFrom(option: (name: string) => unknown): ListenerOptions {
  const defaults = defaultListenerOptions()
  return {
    name: text(option('name')) ?? defaults.name,
    backoff: text(option('backoff')) ?? defaults.backoff,
    memory: number(option('memory'), defaults.memory),
    timeout: number(option('timeout'), defaults.timeout),
    sleep: number(option('sleep'), defaults.sleep),
    maxTries: number(option('tries'), defaults.maxTries),
    rest: number(option('rest'), defaults.rest),
    stopWhenEmpty: option('stop-when-empty') === true,
    force: option('force') === true,
  }
}

/** Laravel's queue:work options from the parsed command options. */
export function workerOptionsFrom(option: (name: string) => unknown): WorkerOptions {
  const defaults = defaultWorkerOptions()
  return {
    name: text(option('name')) ?? defaults.name,
    backoff: text(option('backoff')) ?? defaults.backoff,
    memory: number(option('memory'), defaults.memory),
    timeout: number(option('timeout'), defaults.timeout),
    sleep: number(option('sleep'), defaults.sleep),
    maxTries: number(option('tries'), defaults.maxTries),
    stopWhenEmpty: option('stop-when-empty') === true,
    maxJobs: number(option('max-jobs'), defaults.maxJobs),
    maxTime: number(option('max-time'), defaults.maxTime),
    rest: number(option('rest'), defaults.rest),
    force: option('force') === true,
  }
}

/** The queue:* commands, registered as closure commands (PC1). */
export function registerQueueCommands(kernel: ConsoleKernel, context: QueueCommandContext): void {
  const { container } = context
  const define = (signature: string, description: string, handler: (out: CommandContext) => Promise<number>) =>
    kernel
      .command(signature, async function (this: CommandContext) {
        return handler(this)
      })
      .purpose(description)
  const config = () => container.make(ConfigRepository)
  const defaultConnection = () => String(config().get('queue.default', 'sync'))
  const defaultQueue = (connection: string) => String(config().get(`queue.connections.${connection}.queue`, 'default'))
  const failer = () => container.make(FailedJobProvider)
  const confirmToProceed = (out: CommandContext): boolean => {
    if (!context.app.isProduction() || out.option('force') === true) return true
    out.error('Application in production. Use --force to run this command.')
    return false
  }

  define(
    'queue:work {connection? : The name of the queue connection to work} {--name=default : The name of the worker} ' +
      '{--queue= : The names of the queues to work} {--once : Only process the next job on the queue} ' +
      '{--stop-when-empty : Stop when the queue is empty} {--backoff=0 : Seconds to wait before retrying a job that failed} ' +
      '{--max-jobs=0 : The number of jobs to process before stopping} {--max-time=0 : The maximum number of seconds the worker should run} ' +
      '{--memory=512 : The memory limit in megabytes, measured as V8 heap in use (a Node app on tsx uses about 115 MB at idle)} ' +
      '{--sleep=3 : Seconds to sleep when no job is available} ' +
      '{--rest=0 : Seconds to rest between jobs} {--timeout=60 : The number of seconds a child process can run} ' +
      '{--tries=1 : Number of times to attempt a job before logging it failed} ' +
      '{--force : Force the worker to run even in maintenance mode}',
    'Start processing jobs on the queue as a daemon',
    async (out) => {
      const connection = text(out.argument('connection')) ?? defaultConnection()
      const queue = text(out.option('queue')) ?? defaultQueue(connection)
      const registry = container.make(ClassRegistry)
      await registerAppClasses(context.app.appPath(), registry)
      const name = (job: QueueJob) => job.payload().displayName
      const isDownForMaintenance = () => (container.bound(MaintenanceMode) ? container.make(MaintenanceMode).active() : false)
      const worker = new Worker(
        container.make(QueueManager),
        container,
        {
          processing: (job) => out.line(`  ${localTimestamp()} ${name(job)} RUNNING`),
          processed: (job, ms) => out.line(`  ${localTimestamp()} ${name(job)} ${ms}ms DONE`),
          failed: (job) => out.line(`  ${localTimestamp()} ${name(job)} FAIL`),
          // Only the error's class: its message may carry payload data, and the ExceptionHandler reports it in full.
          exception: (error, job) => out.error(`${job ? `${name(job)}: ` : ''}${errorClass(error)}`),
        },
        isDownForMaintenance,
      )
      const options = workerOptionsFrom((option) => out.option(option))
      out.info(processingMessage(queue))
      if (out.option('once') === true) {
        return worker.runNextJob(connection, queue, options)
      }
      return worker.daemon(connection, queue, options)
    },
  )

  define(
    'queue:listen {connection? : The name of connection} {--name=default : The name of the worker} ' +
      '{--backoff=0 : The number of seconds to wait before retrying a job that encountered an uncaught exception} ' +
      '{--memory=512 : The memory limit in megabytes, measured as V8 heap in use (a Node app on tsx uses about 115 MB at idle)} ' +
      '{--queue= : The queue to listen on} {--sleep=3 : Number of seconds to sleep when no job is available} ' +
      '{--rest=0 : Number of seconds to rest between jobs} {--timeout=60 : The number of seconds a child process can run} ' +
      '{--tries=1 : Number of times to attempt a job before logging it failed} {--stop-when-empty : Stop when the queue is empty} ' +
      '{--force : Force the worker to run even in maintenance mode}',
    'Listen to a given queue',
    async (out) => {
      const connection = text(out.argument('connection')) ?? defaultConnection()
      const queue = text(out.option('queue')) ?? defaultQueue(connection)
      const banner = processingMessage(queue)
      out.info(banner)
      const listener = new Listener(container.make(QueueManager), {
        commandPath: context.app.basePath(),
        spawn: context.spawn,
        // Each `queue:work` starts with the same line as this command; it's shown once.
        output: (type, line) => {
          if (line === banner) return
          if (type === 'out') out.line(line)
          else out.error(line)
        },
      })
      return listener.listen(connection, queue, listenerOptionsFrom((option) => out.option(option)))
    },
  )

  define('queue:restart', 'Restart queue worker daemons after their current job', async (out) => {
    if (!container.bound(CacheManager)) {
      out.error('queue:restart needs a cache store. Register the CacheServiceProvider.')
      return 1
    }
    await container.make(CacheManager).forever(RESTART_CACHE_KEY, Date.now())
    out.info('Broadcasting queue restart signal.')
    return 0
  })

  define('queue:failed', 'List all of the failed queue jobs', async (out) => {
    const jobs = await failer().all()
    if (jobs.length === 0) {
      out.info('No failed jobs found.')
      return 0
    }
    for (const job of jobs) {
      out.line(`  ${formatTimestamp(job.failedAt)} ${job.id} ${job.connection}@${job.queue} ${job.payload.displayName}`)
    }
    return 0
  })

  define(
    'queue:retry {id?* : The ID of the failed job or "all" to retry all jobs} {--queue= : Retry all of the failed jobs for the specified queue}',
    'Retry a failed queue job',
    async (out) => {
      const ids = await retryableIds(list(out.argument('id')), text(out.option('queue')))
      if (ids.length === 0) {
        out.info('No retryable jobs found.')
        return 0
      }
      out.info('Pushing failed queue jobs back onto the queue.')
      let status = 0
      for (const id of ids) {
        const job = await failer().find(id)
        if (!job) {
          out.error(`Unable to find failed job with ID [${id}].`)
          status = 1
          continue
        }
        await retryJob(job)
        out.line(`  ${id} DONE`)
        await failer().forget(id)
      }
      return status
    },
  )

  define('queue:forget {id : The ID of the failed job}', 'Delete a failed queue job', async (out) => {
    if (await failer().forget(String(out.argument('id')))) {
      out.info('Failed job deleted successfully.')
      return 0
    }
    out.error('No failed job matches the given ID.')
    return 1
  })

  define('queue:flush', 'Flush all of the failed queue jobs', async (out) => {
    await failer().flush()
    out.info('All failed jobs deleted successfully.')
    return 0
  })

  define(
    'queue:clear {connection? : The name of the queue connection to clear} {--queue= : The name of the queue to clear} {--force : Force the operation to run when in production}',
    'Delete all of the jobs from the specified queue',
    async (out) => {
      if (!confirmToProceed(out)) return 1
      const connection = text(out.argument('connection')) ?? defaultConnection()
      const queue = text(out.option('queue')) ?? defaultQueue(connection)
      const count = await container.make(QueueManager).connection(connection).clear(queue)
      out.info(`Cleared ${count} ${Str.plural('job', count)} from the [${queue}] queue`)
      return 0
    },
  )

  async function retryableIds(ids: string[], queue: string | undefined): Promise<string[]> {
    if (ids.length === 1 && ids[0] === 'all') return (await failer().all()).map((job) => job.id)
    if (queue !== undefined) return (await failer().all()).filter((job) => job.queue === queue).map((job) => job.id)
    return [...new Set(ids)]
  }

  /**
   * Pushes the payload back with attempts reset and retryUntil recomputed (Laravel's RetryCommand unserializes the
   * command with its data before recomputing retryUntil, rather than a bare instance). The stored value is kept
   * when the job can't be restored (a missing model or a class no longer in the ClassRegistry).
   */
  async function retryJob(job: FailedJob): Promise<void> {
    const payload: QueueJobPayload = { ...(job.payload as QueueJobPayload), attempts: 0 }
    if (payload.retryUntil !== undefined) {
      try {
        const restored = (await restoreJob(payload, container.make(ClassRegistry))) as unknown as { retryUntil?: () => unknown }
        const retryUntil = restored.retryUntil?.()
        if (retryUntil instanceof Date) payload.retryUntil = retryUntil.getTime()
        else if (typeof retryUntil === 'number') payload.retryUntil = retryUntil
      } catch {
        // keep the stored value when the job can't be restored
      }
    }
    await container.make(QueueManager).connection(job.connection).pushRaw(payload, job.queue)
  }
}
