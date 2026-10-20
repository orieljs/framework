import { router, type PollOptions, type ReloadOptions } from '@inertiajs/core'
import { createSignal, getOwner, onCleanup, onMount } from 'solid-js'
import { isServer } from 'solid-js/web'

/** What usePoll() returns: `polling` is reactive (read it in JSX or an effect). */
export interface SolidPoll {
  readonly polling: boolean
  start(): void
  stop(): void
}

/**
 * Inertia's usePoll: reloads the page every `interval` ms (`{ only: ['messages'] }` for a partial reload), from mount
 * (`autoStart: false` waits for `start()`) until the component goes away. Poll requests pause while the tab is hidden
 * unless `keepAlive` is set.
 */
export function usePoll(interval: number, requestOptions: ReloadOptions | (() => ReloadOptions) = {}, options: PollOptions = { keepAlive: false, autoStart: true }): SolidPoll {
  const autoStart = options.autoStart ?? true
  // Nothing polls while the server renders the page.
  const poll = isServer ? { start: () => undefined, stop: () => undefined, destroy: () => undefined } : router.poll(interval, requestOptions, { ...options, autoStart: false })
  const [polling, setPolling] = createSignal(autoStart)
  if (getOwner() !== null) {
    onMount(() => {
      if (autoStart) poll.start()
    })
    onCleanup(() => poll.destroy())
  } else if (autoStart) poll.start()
  return {
    get polling() {
      return polling()
    },
    start() {
      poll.start()
      setPolling(true)
    },
    stop() {
      poll.stop()
      setPolling(false)
    },
  }
}
