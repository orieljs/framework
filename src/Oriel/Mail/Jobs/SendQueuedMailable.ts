import { createHash } from 'node:crypto'
import type { Address, Job, Mailable } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { QueuedMailSender } from '../QueuedMailSender'
import { SHOULD_QUEUE, UNIQUE, uniqueSpecOf } from '../symbols'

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
  'afterCommit',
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
 * The recipients given with Mail.to(), cc() and bcc(), for a unique mailable's id: a sha1 of the three address lists,
 * kept apart and in the order given, so the lock key stays short and holds no address. undefined when all are empty.
 */
function recipientsHash(to: Address[] = [], cc: Address[] = [], bcc: Address[] = []): string | undefined {
  if (to.length + cc.length + bcc.length === 0) return undefined
  const addresses = (list: Address[]) => list.map((recipient) => recipient.address)
  const recipients = JSON.stringify({ to: addresses(to), cc: addresses(cc), bcc: addresses(bcc) })
  return createHash('sha1').update(recipients).digest('hex')
}

/**
 * Dispatched by MailerImpl.queue()/later()/send() (when queueable). Runs on the worker: renders and delivers the
 * mailable through QueuedMailSender, bypassing the queueable check (it's already on the worker, not the request).
 *
 * Carries `SHOULD_QUEUE` on its own prototype, per the Queue/Bus protocol, so `BusDispatcher.dispatch()` — which
 * re-decides queued-or-now on whatever job it's handed — actually enqueues it instead of running it inline; the
 * mailable's own queueability (checked by MailerImpl) only decides whether to wrap it at all. Like Laravel's
 * SendQueuedMailable, it forwards failed(), retryUntil(), middleware() and displayName() to the mailable. Unlike
 * Laravel's, it is unique when the mailable is (Laravel pushes a mailable straight to the queue, past the unique lock).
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
  declare afterCommit?: boolean

  constructor(
    readonly mailerName: string | undefined,
    readonly mailable: Mailable,
    readonly to?: Address[],
    readonly cc?: Address[],
    readonly bcc?: Address[],
  ) {
    copyShouldQueueFields(this as unknown as Record<PropertyKey, unknown>, mailable)
    // A unique mailable (uniqueId(), uniqueFor, ...) makes this job unique, under the mailable's class; the id is
    // `<uniqueId()>:<sha1 of the to, cc and bcc recipients>`, so the same mail to anyone else is not a duplicate.
    const unique = uniqueSpecOf(mailable, mailable.constructor.name)
    if (unique) {
      const recipients = recipientsHash(to, cc, bcc)
      if (recipients !== undefined) unique.id += `:${recipients}`
      ;(this as unknown as Record<PropertyKey, unknown>)[UNIQUE] = unique
    }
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
