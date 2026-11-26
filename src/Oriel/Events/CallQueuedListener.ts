import type { Job } from '@orieljs/contracts'
import { ClassRegistry } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { InvalidListenerError } from './errors'

const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')

type ListenerMembers = Record<string, ((...args: unknown[]) => unknown) | undefined>

/**
 * Wraps a queued listener call as a job (Laravel's CallQueuedListener). Always queueable: Dispatcher only ever
 * builds one after it already decided the wrapped listener wants queueing, so this wrapper's own queueability is
 * unconditional — set on its prototype below — unlike the structural, opt-in check `isQueueableListener()` runs on
 * the wrapped listener itself. Forwards `failed()`, `displayName()`, `retryUntil()` and `middleware()` to a fresh
 * instance of the wrapped listener (the Queue/Bus protocol), so a failing queued listener's own
 * `failed()` hook runs, `queue:failed`/`displayName()` shows the listener's own class name instead of
 * `CallQueuedListener`, and a listener's own `retryUntil()`/`middleware()` are honoured. `delay` (like `queue`,
 * `connection`, `tries`, `backoff`, `timeout`) is a plain field, copied by `Dispatcher.queue()` from
 * `queueOptionsOf()` — never a method — so it needs no forwarding here.
 */
export class CallQueuedListener implements Job {
  connection?: string
  queue?: string
  delay?: number
  tries?: number
  backoff?: number | number[]
  timeout?: number
  afterCommit?: boolean

  constructor(
    public readonly listenerClass: string,
    public readonly method: string,
    public readonly data: unknown[],
  ) {}

  /** A fresh listener instance, resolved through the container (never called with constructor arguments — DI only). */
  private resolve(): ListenerMembers {
    const registry = inject(ClassRegistry)
    const cls = registry.resolve(this.listenerClass)
    return inject(cls) as unknown as ListenerMembers
  }

  async handle(): Promise<void> {
    const instance = this.resolve()
    const method = instance[this.method]
    if (typeof method !== 'function') throw new InvalidListenerError(this.listenerClass)
    await method.apply(instance, this.data)
  }

  async failed(error: unknown): Promise<void> {
    await this.resolve().failed?.(...this.data, error)
  }

  displayName(): string {
    return this.listenerClass
  }

  retryUntil(): unknown {
    return this.resolve().retryUntil?.()
  }

  middleware(): unknown[] {
    return (this.resolve().middleware?.() as unknown[] | undefined) ?? []
  }
}
;(CallQueuedListener.prototype as unknown as Record<symbol, boolean>)[SHOULD_QUEUE] = true
