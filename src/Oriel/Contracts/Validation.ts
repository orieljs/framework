import { token } from './Container'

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
  has(key: string): boolean
  first(key?: string): string | undefined
  get(key: string): string[]
  all(): string[]
  isEmpty(): boolean
  count(): number
  toObject(): Record<string, string[]>
}

export interface Validator {
  passes(): Promise<boolean>
  fails(): Promise<boolean>
  /** Only the keys that have rules. Throws ValidationError (Exceptions.ts) on failure. */
  validated<T = Record<string, unknown>>(): Promise<T>
  /** Valid only after passes()/fails()/validated() has run. */
  errors(): MessageBag
  after(callback: (validator: Validator) => void | Promise<void>): this
}

export type RuleCallback = (
  attribute: string,
  value: unknown,
  parameters: string[],
  data: Record<string, unknown>,
) => boolean | Promise<boolean>

export interface ValidationFactory {
  make(
    data: Record<string, unknown>,
    rules: Rules,
    messages?: Record<string, string>,
    attributes?: Record<string, string>,
  ): Validator
  /** Registers a string rule, e.g. extend('uppercase', fn, ':attribute must be uppercase'). */
  extend(name: string, callback: RuleCallback, message?: string): void
}
export const ValidationFactory = token<ValidationFactory>('Validation.Factory')
