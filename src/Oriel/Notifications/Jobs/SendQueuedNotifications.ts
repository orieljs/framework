import { createHash } from 'node:crypto'
import { NotificationDispatcher as NotificationDispatcherToken, type Job, type Notifiable, type Notification } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { SHOULD_QUEUE, UNIQUE, uniqueSpecOf } from '../symbols'

/** The ShouldQueue options copied from the notification onto the wrapper job. */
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

/** The job hooks Queue reads off a job instance, when the wrapped notification defines them. */
interface JobHooks {
  failed?: (error: unknown) => unknown
  retryUntil?: () => unknown
  middleware?: unknown[] | (() => unknown[])
}

/**
 * Copies the notification's own ShouldQueue fields onto the wrapper job (when set) — same reasoning as Mail's
 * SendQueuedMailable. Uses `declare` fields on the class (no runtime auto-initialization to `undefined`), so a
 * field is a genuinely own property only when the notification actually set it.
 */
function copyShouldQueueFields(target: Record<PropertyKey, unknown>, source: object): void {
  const fields = source as Record<string, unknown>
  for (const option of QUEUE_OPTIONS) {
    if (fields[option] !== undefined) target[option] = fields[option]
  }
}

/**
 * Who a notifiable is, for a unique notification's lock: a model by its morph class and key, anything else by a sha1
 * of its route for the channel (an on-demand notifiable's address: the lock key stays short and holds no address),
 * else by its class.
 */
function notifiableIdentity(notifiable: Notifiable, channel: string | undefined, notification: Notification): string {
  const model = notifiable as Notifiable & { getKey?: () => unknown; getMorphClass?: () => string }
  if (typeof model.getKey === 'function') return `${model.getMorphClass?.() ?? notifiable.constructor.name}:${String(model.getKey())}`
  const route = channel === undefined ? undefined : notifiable.routeNotificationFor(channel, notification)
  if (route === undefined || route === null) return notifiable.constructor.name
  return createHash('sha1').update(typeof route === 'string' ? route : JSON.stringify(route)).digest('hex')
}

/**
 * Dispatched by Dispatcher.send() when the notification is queueable. Runs on the worker: calls sendNow()
 * directly (never send()), so it can't re-detect itself as queueable and loop.
 *
 * Carries `SHOULD_QUEUE` on its own prototype, per the Queue/Bus protocol, so `BusDispatcher.dispatch()` — which
 * re-decides queued-or-now on whatever job it's handed — actually enqueues it instead of running it inline; the
 * notification's own queueability (checked by Dispatcher, above) only decides whether to wrap it at all. Like
 * Laravel's SendQueuedNotifications, it forwards failed(), retryUntil(), middleware() and displayName() to the
 * notification. Unlike Laravel's, it is unique when the notification is (Laravel queues it past the unique lock).
 */
export class SendQueuedNotifications implements Job {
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
    readonly notifiables: Notifiable[],
    readonly notification: Notification,
    readonly channels?: string[],
  ) {
    copyShouldQueueFields(this as unknown as Record<PropertyKey, unknown>, notification)
    // A unique notification (uniqueId(), uniqueFor, ...) makes this job unique, under the notification's class. The
    // channel and the notifiable are part of its id: Dispatcher queues one job per notifiable per channel, and a
    // duplicate is the same notification to the same notifiable on the same channel.
    const unique = uniqueSpecOf(notification, notification.constructor.name)
    if (unique) {
      const recipients = notifiables.map((notifiable) => notifiableIdentity(notifiable, channels?.[0], notification))
      unique.id = [unique.id, channels?.join(',') ?? '', recipients.join(',')].join(':')
      ;(this as unknown as Record<PropertyKey, unknown>)[UNIQUE] = unique
    }
  }

  async handle(): Promise<void> {
    await inject(NotificationDispatcherToken).sendNow(this.notifiables, this.notification, this.channels)
  }

  /** Called by Queue after the final failed attempt. */
  async failed(error: unknown): Promise<void> {
    const hooks = this.notification as unknown as JobHooks
    if (typeof hooks.failed === 'function') await hooks.failed.call(this.notification, error)
  }

  /** `failed_jobs` and `queue:failed` show the notification's class, not the wrapper's. */
  displayName(): string {
    return this.notification.constructor.name
  }

  retryUntil(): unknown {
    const hooks = this.notification as unknown as JobHooks
    return typeof hooks.retryUntil === 'function' ? hooks.retryUntil.call(this.notification) : undefined
  }

  middleware(): unknown[] {
    const declared = (this.notification as unknown as JobHooks).middleware
    return (typeof declared === 'function' ? declared.call(this.notification) : declared) ?? []
  }
}
;(SendQueuedNotifications.prototype as unknown as Record<PropertyKey, unknown>)[SHOULD_QUEUE] = true
