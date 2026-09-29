import type { Builder } from './Builder'
import type { Model } from './Model'

/** A global scope class (Laravel's Scope): its apply() adds constraints to every query of the model. */
export interface Scope {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply(builder: Builder<any>, model: Model): void
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ScopeCallback = (builder: Builder<any>) => void

export type GlobalScope = Scope | ScopeCallback
