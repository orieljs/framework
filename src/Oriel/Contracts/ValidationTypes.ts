import type { UploadedFile } from './Http'
import type { ValidationRule } from './Validation'

/**
 * What one rule tells the validated data's type about a value that passed it. Every member is optional:
 * - `value`: the type of a passing value. A field's type is the intersection of its rules' values
 *   (`'string|in:a,b'` is `'a' | 'b'`); a field whose rules set none is `unknown`.
 * - `presence`: `'required'` puts the key in the data and rules out null (`required`, `accepted`); `'present'` puts
 *   the key in the data; `'filled'` rules out null without putting the key in; `'excluded'` leaves the key out;
 *   `'optional'` may leave the key out whatever else would put it in (`sometimes` skips a missing key, and a rule that
 *   excludes the field under a condition drops it with its children), so the key is optional and doesn't put its
 *   parent in. A key nothing puts in is optional, as the validated data has only the keys the input had.
 * - `each`: on a field that also has `array`, the type of each item instead of `value` (`in` checks every item of an
 *   array: `'array|in:a,b'` is `Array<'a' | 'b'>`).
 * - `nullable`: null passes, unless a `'required'` or `'filled'` rule says otherwise.
 */
export interface RuleTyping {
  value?: unknown
  each?: unknown
  presence?: 'required' | 'present' | 'filled' | 'excluded' | 'optional'
  nullable?: true
}

/** A number, or the text of one: a form sends every field as text, and `integer` and `numeric` accept both. */
export type NumericValue = number | `${number}`

/** `a,b,c` → `'a' | 'b' | 'c'`: a rule's comma-separated parameters, as Validator splits them. */
export type RuleParameterList<P extends string> = P extends `${infer Head},${infer Tail}` ? Head | RuleParameterList<Tail> : P

/**
 * What `in` (and `Rule.in()`) lets through: it compares the value's text with each listed value, so `'1'` lets the
 * number 1 through too, and `'true'` the boolean. A list known only as `string` (`` `in:${list.join(',')}` ``) says
 * nothing, as any value whose text is listed passes.
 */
export type InValue<V> = string extends V
  ? unknown
  : V extends string
    ? V | (V extends `${infer N extends number}` ? N : never) | (V extends 'true' ? true : V extends 'false' ? false : never)
    : V extends number | boolean
      ? V | `${V}`
      : V

/**
 * The string rules that tell the validated data's type something, by name, each a RuleTyping. `Parameters` is the
 * rule's text after the colon (`'a,b'` for `in:a,b`). A rule that only checks a value it doesn't change the type of
 * (`max`, `confirmed`, `unique`) has no entry. Add a member for a new type-setting rule; an app adds its own
 * `Validator.extend()` rules by declaration merging, with the same type parameter.
 */
export interface ValidationRuleTypes<Parameters extends string = string> {
  required: { presence: 'required' }
  /** Skips the field when the key is missing, so the key may be left out even with `required`. */
  sometimes: { presence: 'optional' }
  nullable: { nullable: true }
  accepted: { presence: 'required'; value: true | 1 | 'yes' | 'on' | '1' | 'true' }
  declined: { presence: 'required'; value: false | 0 | 'no' | 'off' | '0' | 'false' }
  present: { presence: 'present' }
  filled: { presence: 'filled' }
  missing: { presence: 'excluded' }
  exclude: { presence: 'excluded' }
  /** Drop the field, children and all, under a condition, so the key may be left out even with `required`. */
  exclude_if: { presence: 'optional' }
  exclude_unless: { presence: 'optional' }
  exclude_with: { presence: 'optional' }
  exclude_without: { presence: 'optional' }
  /**
   * Passes only when the field is missing or empty, so a value that is there is null, blank or whitespace-only text,
   * [] or {}.
   */
  prohibited: { value: null | string | [] | Record<string, never> }

  string: { value: string }
  /** `integer:strict` and `numeric:strict` refuse the text of a number. */
  integer: { value: Parameters extends 'strict' ? number : NumericValue }
  numeric: { value: Parameters extends 'strict' ? number : NumericValue }
  /** `boolean:strict` lets only true and false through. */
  boolean: { value: Parameters extends 'strict' ? boolean : boolean | 0 | 1 | '0' | '1' }
  /** `array` is a list; `array:a,b` an object whose keys are among those named. */
  array: { value: Parameters extends '' ? unknown[] : { [K in RuleParameterList<Parameters>]?: unknown } }
  list: { value: unknown[] }
  contains: { value: unknown[] }
  doesnt_contain: { value: unknown[] }
  required_array_keys: { value: { [K in RuleParameterList<Parameters>]: unknown } }
  in_array_keys: { value: Record<string, unknown> }

  email: { value: string }
  url: { value: string }
  uuid: { value: string }
  alpha: { value: string }
  alpha_num: { value: string }
  alpha_dash: { value: string }
  regex: { value: string }
  lowercase: { value: string | number }
  uppercase: { value: string | number }
  ascii: { value: string | number }
  hex_color: { value: string }
  json: { value: string }
  ip: { value: string }
  ipv4: { value: string }
  ipv6: { value: string }
  mac_address: { value: string }
  ulid: { value: string }
  timezone: { value: string }
  active_url: { value: string }
  digits: { value: NumericValue }
  digits_between: { value: NumericValue }
  max_digits: { value: NumericValue }
  min_digits: { value: NumericValue }
  decimal: { value: NumericValue }
  multiple_of: { value: NumericValue }
  date: { value: string }
  /** A number passes a format made of digits (`Y`, `U`), as in Laravel. */
  date_format: { value: string | number }
  /** A number passes the comparisons as a timestamp, as in Laravel; with `date` in the set, the value is text. */
  before: { value: string | number }
  before_or_equal: { value: string | number }
  after: { value: string | number }
  after_or_equal: { value: string | number }
  date_equals: { value: string | number }
  current_password: { value: string }
  in: { value: InValue<RuleParameterList<Parameters>>; each: InValue<RuleParameterList<Parameters>> }

  file: { value: UploadedFile }
  image: { value: UploadedFile }
  mimes: { value: UploadedFile }
  mimetypes: { value: UploadedFile }
  extensions: { value: UploadedFile }
  dimensions: { value: UploadedFile }
}

/**
 * A rule object that tells the validated data's type what it lets through, as a string rule's entry in
 * ValidationRuleTypes does. `__typing` is never set or read at run time: declare it (`declare readonly __typing?:
 * { value: string }`). A rule object without it changes nothing, so its field takes the type of the string rules
 * beside it (`['required', 'string', new Uppercase()]` is a string).
 */
export interface TypedValidationRule<T extends RuleTyping = RuleTyping> extends ValidationRule {
  readonly __typing?: T
}

type RuleName<R extends string> = R extends `${infer Name}:${string}` ? Name : R
type RuleParameters<R extends string> = R extends `${string}:${infer Parameters}` ? Parameters : ''
type PipeRules<S extends string> = S extends `${infer Head}|${infer Tail}` ? Head | PipeRules<Tail> : S

/** What a rule without an entry, or a rule object without `__typing`, says: nothing. */
type NoTyping = Record<never, never>

type StringRuleTyping<R extends string> = R extends unknown
  ? RuleName<R> extends keyof ValidationRuleTypes
    ? ValidationRuleTypes<RuleParameters<R>>[RuleName<R>]
    : NoTyping
  : never

type ObjectRuleTyping<O> = '__typing' extends keyof O ? Exclude<O['__typing' & keyof O], undefined> : NoTyping

type ItemTyping<I> = I extends string ? StringRuleTyping<I> : ObjectRuleTyping<I>

/** The typings of one field's rules, as a union: `'required|string'` or `['required', 'string', rule]`. */
type SpecTypings<Spec> = Spec extends string
  ? StringRuleTyping<PipeRules<Spec>>
  : Spec extends ReadonlyArray<infer Item>
    ? ItemTyping<Item>
    : NoTyping

/** A rule string the compiler only knows as `string` (rules written without `as const`) says nothing. */
type IsWide<Spec> = Spec extends string ? (string extends Spec ? true : false) : Spec extends ReadonlyArray<infer Item> ? (string extends Extract<Item, string> ? true : false) : false

type Intersect<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void ? I : never
type Boxed<T> = T extends { value: infer V } ? { v: V } : never
type BoxedEach<T> = T extends { each: infer E } ? { v: E } : never
type Unbox<B> = [B] extends [never] ? unknown : Intersect<B> extends { v: infer V } ? V : never
type WithoutEach<T> = T extends { each: unknown } ? never : T

/** The intersection of the rules' values; on an array, the rules with `each` type its items instead. */
type ValueOf<T> = [BoxedEach<T>] extends [never]
  ? Unbox<Boxed<T>>
  : Unbox<Boxed<WithoutEach<T>>> extends readonly unknown[]
    ? Array<Unbox<BoxedEach<T>>>
    : Unbox<Boxed<T>>
type PresenceOf<T> = T extends { presence: infer P } ? P : never
type NullableOf<T> = T extends { nullable: true } ? true : never

interface FieldInfo {
  value: unknown
  required: boolean
  optional: boolean
  nullable: boolean
  excluded: boolean
}

type FieldFrom<T, Optional = [Extract<PresenceOf<T>, 'optional'>] extends [never] ? false : true> = {
  value: ValueOf<T>
  required: Optional extends true ? false : [Extract<PresenceOf<T>, 'required' | 'present'>] extends [never] ? false : true
  optional: Optional
  nullable: [NullableOf<T>] extends [never] ? false : [Extract<PresenceOf<T>, 'required' | 'filled'>] extends [never] ? true : false
  excluded: [Extract<PresenceOf<T>, 'excluded'>] extends [never] ? false : true
}

/** Rules the compiler only knows as `string` say nothing, not even that the key is there. */
type FieldOf<Spec> = IsWide<Spec> extends true ? NoRules : FieldFrom<SpecTypings<Spec>>
type NoRules = { value: unknown; required: false; optional: false; nullable: false; excluded: false }

type Keys<R> = Extract<keyof R, string>
type Head<K extends string> = K extends `${infer H}.${string}` ? H : K
type Heads<R> = Head<Keys<R>>
type Children<R, H extends string> = { [K in Keys<R> as K extends `${H}.${infer Rest}` ? Rest : never]: R[K] }
type HasChildren<R, H extends string> = [Keys<Children<R, H>>] extends [never] ? false : true
type Own<R, H extends string> = H extends keyof R ? FieldOf<R[H]> : NoRules
type OrNull<T, Nullable> = Nullable extends true ? T | null : T

/**
 * A wildcard's rules (`items.*.name`) make an array of what they describe; dotted keys (`author.name`) an object.
 * Without a rule that makes the parent a list (`array`, `list`), validated() may give an object instead: an object
 * sent under `items.*` stays one, and a sparse match (`{ items: [{}, { qty: 1 }] }`) keeps its index keys.
 */
type Structure<C, Parent> = '*' extends Heads<C> ? Items<ValueAt<C, '*'>, Parent> : Shape<C>
type Items<V, Parent> = [Parent] extends [readonly unknown[]] ? V[] : V[] | Record<string, V>

type ValueAt<R, H extends string, F extends FieldInfo = Own<R, H>> = OrNull<HasChildren<R, H> extends true ? Structure<Children<R, H>, F['value']> : F['value'], F['nullable']>

/**
 * A key is in the data when a rule puts it there, or when a child key without a wildcard is required, unless a rule
 * may leave it out.
 */
type IsRequired<R, H extends string> = Own<R, H>['optional'] extends true
  ? false
  : Own<R, H>['required'] extends true
    ? true
    : HasChildren<R, H> extends true
      ? '*' extends Heads<Children<R, H>>
        ? false
        : [RequiredHeads<Children<R, H>>] extends [never]
          ? false
          : true
      : false

type RequiredHeads<R> = { [H in Heads<R>]: Own<R, H>['excluded'] extends true ? never : IsRequired<R, H> extends true ? H : never }[Heads<R>]

type Simplify<T> = { [K in keyof T]: T[K] } & {}

type Shape<R> = string extends Keys<R>
  ? Record<string, unknown>
  : Simplify<
      { [H in Heads<R> as Own<R, H>['excluded'] extends true ? never : IsRequired<R, H> extends true ? H : never]: ValueAt<R, H> } & {
        [H in Heads<R> as Own<R, H>['excluded'] extends true ? never : IsRequired<R, H> extends true ? never : H]?: ValueAt<R, H>
      }
    >

/**
 * The type of one field's passing value, from its rule string: `'nullable|integer'` → `number | \`${number}\` | null`.
 * A rule string the compiler only knows as `string` gives unknown.
 */
export type InferRuleType<S extends string> = string extends S ? unknown : OrNull<FieldOf<S>['value'], FieldOf<S>['nullable']>

/**
 * The validated data a Rules object gives: nested as Validator's validated() nests it (`author.name` → `{ author: {
 * name } }`, `tags.*` → an array, or an object too unless `tags` has `array` or `list`), each key optional unless a
 * rule puts it in, each value typed by its rules. Rules known only as `Rules` (or any `Record<string, …>`) give
 * `Record<string, unknown>`, and rule strings known only as `string` give optional keys of unknown. Write a
 * FormRequest's `rules()` with `as const` so its rule strings keep their text; `request().validate({ … })` needs
 * nothing.
 */
export type InferValidatedType<R> = R extends unknown ? Shape<R> : never
