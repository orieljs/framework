import type { Address, Job, Mailable } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { QueuedMailSender } from '../QueuedMailSender'
import { SHOULD_QUEUE } from '../symbols'

/** The ShouldQueue options copied from the mailable onto the wrapper job. */
const QUEUE_OPTIONS = [
  'connection',
  'queue',
  'delay',
  'tries',
  'backoff',
  'timeout',
  'failOnTimeout',
  'deleteWhenMissingModels',
] as const

/** The job hooks Queue reads off a job instance, when the wrapped mailable defines them. */
interface JobHooks {
  failed?: (error: unknown) => unknown
  retryUntil?: () => unknown
  middleware?: unknown[] | (() => unknown[])
}

/** Copies the mailable's own ShouldQueue fields onto the wrapper job (when set), so once Queue actually runs the
 * job, its delay/retry/backoff/connection routing reflects what the app developer put on the Mailable. Uses
 * `declare` fields on the class (no runtime auto-initialization to `undefined`), so a field is a genuinely own
 * property only when the mailable actually set it. */
function copyShouldQueueFields(target: Record<PropertyKey, unknown>, source: object): void {
  const fields = source as Record<string, unknown>
  for (const option of QUEUE_OPTIONS) {
    if (fields[option] !== undefined) target[option] = fields[option]
  }
}

/**
 * Dispatched by MailerImpl.queue()/later()/send() (when queueable). Runs on the worker: renders and delivers the
 * mailable through QueuedMailSender, bypassing the queueable check (it's already on the worker, not the request).
 *
 * Carries `SHOULD_QUEUE` on its own prototype, per the Queue/Bus protocol, so `BusDispatcher.dispatch()` — which
 * re-decides queued-or-now on whatever job it's handed — actually enqueues it instead of running it inline; the
 * mailable's own queueability (checked by MailerImpl) only decides whether to wrap it at all. Like Laravel's
 * SendQueuedMailable, it forwards failed(), retryUntil(), middleware() and displayName() to the mailable.
 */
export class SendQueuedMailable implements Job {
  declare connection?: string
  declare queue?: string
  declare delay?: number
  declare tries?: number
  declare backoff?: number | number[]
  declare timeout?: number
  declare failOnTimeout?: boolean
  declare deleteWhenMissingModels?: boolean

  constructor(
    readonly mailerName: string | undefined,
    readonly mailable: Mailable,
    readonly to?: Address[],
    readonly cc?: Address[],
    readonly bcc?: Address[],
  ) {
    copyShouldQueueFields(this as unknown as Record<PropertyKey, unknown>, mailable)
  }

  async handle(): Promise<void> {
    await inject(QueuedMailSender).sendNow(this.mailerName, this.mailable, { to: this.to, cc: this.cc, bcc: this.bcc })
  }

  /** Called by Queue after the final failed attempt. */
  async failed(error: unknown): Promise<void> {
    const hooks = this.mailable as unknown as JobHooks
    if (typeof hooks.failed === 'function') await hooks.failed.call(this.mailable, error)
  }

  /** `failed_jobs` and `queue:failed` show the mailable's class, not the wrapper's. */
  displayName(): string {
    return this.mailable.constructor.name
  }

  retryUntil(): unknown {
    const hooks = this.mailable as unknown as JobHooks
    return typeof hooks.retryUntil === 'function' ? hooks.retryUntil.call(this.mailable) : undefined
  }

  middleware(): unknown[] {
    const declared = (this.mailable as unknown as JobHooks).middleware
    return (typeof declared === 'function' ? declared.call(this.mailable) : declared) ?? []
  }
}
;(SendQueuedMailable.prototype as unknown as Record<PropertyKey, unknown>)[SHOULD_QUEUE] = true
