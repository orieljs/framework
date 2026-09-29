import { AsyncLocalStorage } from 'node:async_hooks'
import { EventDispatcher } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { LogicError } from '../errors'

/** Laravel's model events. The -ing events of save, delete and restore can cancel by returning false. */
export const MODEL_EVENTS = [
  'retrieved', 'creating', 'created', 'updating', 'updated', 'saving', 'saved',
  'deleting', 'deleted', 'restoring', 'restored', 'forceDeleting', 'forceDeleted',
] as const
export type ModelEvent = (typeof MODEL_EVENTS)[number]

/** A listener receives the model. Returning false from a halting event cancels the operation. */
export type ModelListener<M> = (model: M) => unknown

const muted = new AsyncLocalStorage<boolean>()

/** 'eloquent.created: Post' (Laravel uses the fully qualified class name; Oriel uses the class name). */
export function modelEventName(event: string, className: string): string {
  return `eloquent.${event}: ${className}`
}

/** The EventDispatcher of the current container, when one is bound. Firing without one is a no-op. */
export function eventDispatcher(): EventDispatcher | undefined {
  const container = currentContainer()
  return container?.bound(EventDispatcher) ? container.make(EventDispatcher) : undefined
}

/** The dispatcher for registering listeners: required, because silently dropping an observer would hide a bug. */
export function requireEventDispatcher(className: string): EventDispatcher {
  const dispatcher = eventDispatcher()
  if (!dispatcher) {
    throw new LogicError(`Registering model events on [${className}] needs an EventDispatcher. Is EventServiceProvider registered?`)
  }
  return dispatcher
}

/** Runs fn with model events off, for this async context only (Model.withoutEvents, saveQuietly). */
export function withoutModelEvents<R>(fn: () => R): R {
  return muted.run(true, fn)
}

export function modelEventsMuted(): boolean {
  return muted.getStore() === true
}
