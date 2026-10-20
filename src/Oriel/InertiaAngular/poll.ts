import { afterNextRender, DestroyRef, inject, signal } from '@angular/core'
import { router, type PollOptions, type ReloadOptions } from '@inertiajs/core'

/** What usePoll() returns: `polling` reads a signal, so templates and computed() follow it. */
export interface InertiaPoll {
  readonly polling: boolean
  start(): void
  stop(): void
}

/**
 * Inertia's usePoll: reloads the page every `interval` ms (`{ only: ['messages'] }` for a partial reload), from the
 * first render (`autoStart: false` waits for `start()`) until the component is destroyed. Poll requests pause while
 * the tab is hidden unless `keepAlive` is set. Call it in an injection context (a field initializer or constructor).
 */
export function usePoll(interval: number, requestOptions: ReloadOptions | (() => ReloadOptions) = {}, options: PollOptions = { keepAlive: false, autoStart: true }): InertiaPoll {
  const autoStart = options.autoStart ?? true
  const poll = router.poll(interval, requestOptions, { ...options, autoStart: false })
  const polling = signal(autoStart)
  if (autoStart) afterNextRender(() => poll.start())
  inject(DestroyRef).onDestroy(() => poll.destroy())
  return {
    get polling() {
      return polling()
    },
    start() {
      poll.start()
      polling.set(true)
    },
    stop() {
      poll.stop()
      polling.set(false)
    },
  }
}
