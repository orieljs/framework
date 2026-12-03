import { token } from './Container'
import type { Enumerable } from './Support'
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

/** Laravel's ValidatedInput: what `safe()` gives, the validated data with helpers to pick from it. */
export interface ValidatedInput<T extends object = Record<string, unknown>> {
  all(): T
  only<K extends keyof T & string>(...keys: Array<K | readonly K[]>): Pick<T, K>
  except<K extends keyof T & string>(...keys: Array<K | readonly K[]>): Omit<T, K>
  merge<U extends Record<string, unknown>>(values: U): ValidatedInput<T & U>
  /** A collection: the values, or those of the list at `key`. */
  collect(key?: string): Enumerable<unknown>
  /** Whether every key given is there. */
  has(...keys: Array<string | readonly string[]>): boolean
  input(key?: string, defaultValue?: unknown): unknown
}

/** `R` is the rules' type: `validated()` is typed from them, as `request().validate()` is. */
export interface Validator<R extends Rules = Rules> {
  passes(): Promise<boolean>
  fails(): Promise<boolean>
  /** Only the keys that have rules. Throws ValidationError (Exceptions.ts) on failure. */
  validated<T = InferValidatedType<R>>(): Promise<T>
  /** validated() as a ValidatedInput, for `only()`, `except()` and `merge()`. */
  safe(): Promise<ValidatedInput<InferValidatedType<R>>>
  /** Laravel's stopOnFirstFailure(): no field is validated once one has failed (after() callbacks still run). */
  stopOnFirstFailure(stop?: boolean): this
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
