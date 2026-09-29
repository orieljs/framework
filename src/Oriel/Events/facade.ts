import type { EventDispatcher } from '@orieljs/contracts'
import { EventDispatcher as EventDispatcherToken } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'

export const Event = facade<EventDispatcher>(EventDispatcherToken)

/** Laravel's event() helper: dispatches through the current container's EventDispatcher. */
export function event(eventValue: object | string, payload?: unknown[]): Promise<unknown[]> {
  return inject(EventDispatcherToken).dispatch(eventValue, payload)
}
