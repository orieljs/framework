import { token } from './Container'
import type { InferValidatedType } from './ValidationTypes'

/** A rule object (Laravel's ValidationRule). Call fail() to reject the value. */
export interface ValidationRule {
  validate(
    attribute: string,
    value: unknown,
    fail: (message: string) => void,
    data: Record<string, unknown>,
  ): void | Promise<void>
}

/** 'required|string|max:255', or an array mixing strings and rule objects. Keys support dot + `*` wildcards. */
export type Rules = Record<string, string | ReadonlyArray<string | ValidationRule>>

export interface MessageBag {
  add(key: string, message: string): void
  has(key: string): boolean
  first(key?: string): string | undefined
  get(key: string): string[]
  all(): string[]
  isEmpty(): boolean
  count(): number
  toObject(): Record<string, string[]>
}

/** `R` is the rules' type: `validated()` is typed from them, as `request().validate()` is. */
export interface Validator<R extends Rules = Rules> {
  passes(): Promise<boolean>
  fails(): Promise<boolean>
  /** Only the keys that have rules. Throws ValidationError (Exceptions.ts) on failure. */
  validated<T = InferValidatedType<R>>(): Promise<T>
  /** Valid only after passes()/fails()/validated() has run. */
  errors(): MessageBag
  after(callback: (validator: Validator) => void | Promise<void>): this
  /** Adds a failure message for `field` (from an after() hook). */
  fail(field: string, message: string): void
}

export type RuleCallback = (
  attribute: string,
  value: unknown,
  parameters: string[],
  data: Record<string, unknown>,
) => boolean | Promise<boolean>

export interface ValidationFactory {
  make<const R extends Rules>(
    data: Record<string, unknown>,
    rules: R,
    messages?: Record<string, string>,
    attributes?: Record<string, string>,
  ): Validator<R>
  /** Registers a string rule, e.g. extend('uppercase', fn, ':attribute must be uppercase'). */
  extend(name: string, callback: RuleCallback, message?: string): void
}
export const ValidationFactory = token<ValidationFactory>('Validation.Factory')
