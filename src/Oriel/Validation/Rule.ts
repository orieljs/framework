import type { InValue, RuleTyping, TypedValidationRule, UploadedFile, ValidationRule } from '@orieljs/contracts'
import { applyReplacements, DEFAULT_MESSAGES, defaultAttributeName } from './messages'
import type { ExpandingRule } from './parse'
import { alike } from './rules/array'
import { guessColumn, matchingRecordExists } from './rules/database'
import { PasswordRule } from './rules/password'
import { isListed } from './rules/size'

/**
 * Base for the fluent builders. Each one reports under a built-in rule name (`in`, `unique`, `exists`), so when it
 * runs inside a Validator its failure goes through exactly the same lookup as the string rule: custom messages
 * ("email.unique", "items.*.email.unique", "unique"), custom attributes, then the default text. Called directly
 * as a plain ValidationRule, validate() fails with the default English message.
 */
export abstract class BuiltinRuleObject<T extends RuleTyping = Record<never, never>> implements TypedValidationRule<T> {
  abstract readonly ruleName: string
  /** What a passing value is, for the validated data's type (`T`); never set at run time. */
  declare readonly __typing?: T

  /** `ruleNames`: the field's named rules, when it runs inside a Validator (`Rule.in()` reads `array`). */
  abstract passes(attribute: string, value: unknown, data: Record<string, unknown>, expandedFromWildcard?: boolean, ruleNames?: readonly string[]): boolean | Promise<boolean>

  /** The parameters its message shows (`:values` of Rule.doesntContain()), as the string rule's would be. */
  messageParameters(): string[] {
    return []
  }

  // Declares all 4 contract parameters so a subclass's inferred type (from `Rule.in(...)` etc.) still accepts a
  // call with the full 4-arg ValidationRule.validate signature, as Rule.test.ts makes.
  async validate(attribute: string, value: unknown, fail: (message: string) => void, data: Record<string, unknown>, expandedFromWildcard = false): Promise<void> {
    if (await this.passes(attribute, value, data, expandedFromWildcard)) return
    fail(applyReplacements(DEFAULT_MESSAGES[this.ruleName]!, { attribute: defaultAttributeName(attribute), values: this.messageParameters().join(', ') }))
  }
}

/**
 * What `Rule.in(values)` lets through. A list the compiler only knows as `string[]` says nothing: any value whose text
 * is listed passes (the number 1 for '1'), so `string` would be too narrow. A rule string known only as `string` is
 * treated the same way.
 */
type InTyping<V> = string extends V ? Record<never, never> : { value: InValue<V>; each: InValue<V> }

class InRule<V> extends BuiltinRuleObject<InTyping<V>> {
  readonly ruleName = 'in'

  constructor(private readonly values: readonly V[]) {
    super()
  }

  passes(_attribute: string, value: unknown, _data?: Record<string, unknown>, _expanded?: boolean, ruleNames: readonly string[] = []): boolean {
    return isListed(value, this.values.map(String), ruleNames)
  }
}

class NotInRule extends BuiltinRuleObject {
  readonly ruleName = 'not_in'

  constructor(private readonly values: readonly unknown[]) {
    super()
  }

  passes(_attribute: string, value: unknown, _data?: Record<string, unknown>, _expanded?: boolean, ruleNames: readonly string[] = []): boolean {
    return !isListed(value, this.values.map(String), ruleNames)
  }
}

/** A TypeScript enum, or an `as const` object of string and number values. */
type EnumLike = Record<string, string | number>

/**
 * The enum's values. A numeric enum's reverse mapping is left out: TypeScript adds `'-1': 'Unknown'` for
 * `Unknown = -1`, a key that is the text of a number member and names that member.
 */
const enumValues = (type: EnumLike): Array<string | number> =>
  Object.entries(type)
    .filter(([key, value]) => !(typeof value === 'string' && typeof type[value] === 'number' && String(type[value]) === key))
    .map(([, value]) => value)

/**
 * Laravel's Rule::enum(): one of the enum's values; for a numeric enum, its number or exactly the text of it (a form
 * sends text: `'1'`, not `'1.0'` or `'01'`). only() and except() narrow the values.
 */
class EnumRule<E extends EnumLike> extends BuiltinRuleObject<{ value: InValue<E[keyof E]> }> {
  readonly ruleName = 'enum'
  #only: unknown[] = []
  #except: unknown[] = []

  constructor(private readonly type: E) {
    super()
  }

  only(values: E[keyof E] | ReadonlyArray<E[keyof E]>): this {
    this.#only = Array.isArray(values) ? [...(values as ReadonlyArray<E[keyof E]>)] : [values]
    return this
  }

  except(values: E[keyof E] | ReadonlyArray<E[keyof E]>): this {
    this.#except = Array.isArray(values) ? [...(values as ReadonlyArray<E[keyof E]>)] : [values]
    return this
  }

  passes(_attribute: string, value: unknown): boolean {
    const match = enumValues(this.type).find((candidate) => candidate === value || (typeof candidate === 'number' && typeof value === 'string' && String(candidate) === value))
    if (match === undefined) return false
    return this.#only.length > 0 ? this.#only.includes(match) : !this.#except.includes(match)
  }
}

/** Laravel's Rule::contains() and Rule::doesntContain(): every value is an item of the array, or none is. */
class ContainsRule extends BuiltinRuleObject<{ value: unknown[] }> {
  constructor(
    readonly ruleName: 'contains' | 'doesnt_contain',
    private readonly values: readonly unknown[],
  ) {
    super()
  }

  passes(_attribute: string, value: unknown): boolean {
    if (!Array.isArray(value)) return false
    const found = (needle: unknown) => value.some((item) => alike(item, needle))
    return this.ruleName === 'contains' ? this.values.every(found) : !this.values.some(found)
  }

  override messageParameters(): string[] {
    return this.values.map(String)
  }
}

/** Rules for the field: a rule string, a list, or a callback given the data that returns one. */
type RuleSet = string | ReadonlyArray<string | ValidationRule> | ((data: Record<string, unknown>) => string | ReadonlyArray<string | ValidationRule>)

/**
 * Base for the builders that stand for string rules (Laravel's RequiredIf, ConditionalRules, ArrayRule, Dimensions):
 * the Validator puts the rules expandRules() returns in their place, so they run only inside a Validator.
 */
abstract class ExpandingRuleObject<T extends RuleTyping = Record<never, never>> implements ExpandingRule, TypedValidationRule<T> {
  declare readonly __typing?: T

  abstract expandRules(data: Record<string, unknown>): string | ReadonlyArray<string | ValidationRule>

  validate(): never {
    throw new Error(`${this.constructor.name} stands for string rules: use it in a Validator's rules.`)
  }
}

/** Rule.requiredIf(), Rule.excludeIf(), Rule.prohibitedIf(): the rule when the condition holds, else nothing. */
class ConditionalRule<T extends RuleTyping = Record<never, never>> extends ExpandingRuleObject<T> {
  constructor(
    private readonly rule: 'required' | 'exclude' | 'prohibited',
    private readonly condition: boolean | (() => boolean),
  ) {
    super()
  }

  expandRules(): string {
    return (typeof this.condition === 'function' ? this.condition() : this.condition) ? this.rule : ''
  }
}

/** Laravel's ConditionalRules (Rule.when() and Rule.unless()): one set of rules or the other, chosen from the data. */
class ConditionalRules extends ExpandingRuleObject {
  constructor(
    private readonly condition: boolean | ((data: Record<string, unknown>) => boolean),
    private readonly rules: RuleSet,
    private readonly defaultRules: RuleSet,
    private readonly negate = false,
  ) {
    super()
  }

  expandRules(data: Record<string, unknown>): string | ReadonlyArray<string | ValidationRule> {
    const holds = (typeof this.condition === 'function' ? this.condition(data) : this.condition) !== this.negate
    const chosen = holds ? this.rules : this.defaultRules
    return typeof chosen === 'function' ? chosen(data) : chosen
  }
}

/** Laravel's Rule::array(): `array`, or `array:a,b` (an object whose keys are among those named). */
class ArrayRule<K extends string> extends ExpandingRuleObject<{ value: [K] extends [never] ? unknown[] : { [P in K]?: unknown } }> {
  constructor(private readonly keys: readonly K[]) {
    super()
  }

  expandRules(): string {
    return this.keys.length === 0 ? 'array' : `array:${this.keys.join(',')}`
  }
}

type DimensionConstraints = Partial<Record<'width' | 'height' | 'min_width' | 'min_height' | 'max_width' | 'max_height' | 'ratio', number>>

/** Laravel's Rule::dimensions(): the dimensions rule, from an object or fluently (`.maxWidth(1000).ratio(3 / 2)`). */
class DimensionsRule extends ExpandingRuleObject<{ value: UploadedFile }> {
  readonly #constraints: DimensionConstraints

  constructor(constraints: DimensionConstraints) {
    super()
    this.#constraints = { ...constraints }
  }

  width(pixels: number): this {
    return this.set('width', pixels)
  }
  height(pixels: number): this {
    return this.set('height', pixels)
  }
  minWidth(pixels: number): this {
    return this.set('min_width', pixels)
  }
  minHeight(pixels: number): this {
    return this.set('min_height', pixels)
  }
  maxWidth(pixels: number): this {
    return this.set('max_width', pixels)
  }
  maxHeight(pixels: number): this {
    return this.set('max_height', pixels)
  }
  /** Width over height: `ratio(3 / 2)`. */
  ratio(ratio: number): this {
    return this.set('ratio', ratio)
  }

  /** `dimensions:max_width=1000,ratio=1.5`, Laravel's __toString(). */
  override toString(): string {
    return `dimensions:${Object.entries(this.#constraints)
      .map(([key, value]) => `${key}=${value}`)
      .join(',')}`
  }

  expandRules(): string {
    return this.toString()
  }

  private set(key: keyof DimensionConstraints, value: number): this {
    this.#constraints[key] = value
    return this
  }
}

/** Structural shape of Database's Model — duck-typed so this package never imports `@orieljs/database` (B27). */
interface ModelInstanceLike {
  getKey(): unknown
  getKeyName(): string
}

function isModelInstance(value: unknown): value is ModelInstanceLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ModelInstanceLike).getKey === 'function' &&
    typeof (value as ModelInstanceLike).getKeyName === 'function'
  )
}

class UniqueRule extends BuiltinRuleObject {
  readonly ruleName = 'unique'
  private exceptId: unknown
  private idColumnName: string | undefined

  constructor(
    private readonly table: string,
    private readonly column?: string,
  ) {
    super()
  }

  /**
   * Excludes the current record from the uniqueness check. Laravel's `Rule::unique('users')->ignore($user)` accepts
   * a model directly (the common case: "update your profile without changing your email"), so a model instance is
   * bound by its key (`getKey()`/`getKeyName()`), not the object itself — the object would reach the query builder
   * as an opaque value and either be rejected by the driver or stringified (B27). A plain id still works as before;
   * null (or "NULL") excludes nothing.
   */
  ignore(id: unknown, idColumn?: string): this {
    if (isModelInstance(id)) {
      this.exceptId = id.getKey()
      this.idColumnName = idColumn ?? id.getKeyName()
    } else {
      this.exceptId = id
      this.idColumnName = idColumn ?? 'id'
    }
    return this
  }

  async passes(attribute: string, value: unknown, _data?: Record<string, unknown>, expandedFromWildcard = false): Promise<boolean> {
    const column = this.column ?? guessColumn(attribute, expandedFromWildcard)
    return !(await matchingRecordExists(this.table, column, value, this.exceptId, this.idColumnName ?? 'id'))
  }
}

class ExistsRule extends BuiltinRuleObject {
  readonly ruleName = 'exists'

  constructor(
    private readonly table: string,
    private readonly column?: string,
  ) {
    super()
  }

  passes(attribute: string, value: unknown, _data?: Record<string, unknown>, expandedFromWildcard = false): Promise<boolean> {
    return matchingRecordExists(this.table, this.column ?? guessColumn(attribute, expandedFromWildcard), value)
  }
}

/** Fluent rule-object builders, for when a plain string rule can't express what's needed (e.g. .ignore()). */
export const Rule = {
  /** One of `values`, compared as text (as `in:a,b`); typed as those values: `Rule.in(['draft', 'publish'])`. */
  in: <const V extends readonly unknown[]>(values: V): InRule<V[number]> => new InRule<V[number]>(values),
  /** None of `values`, compared as text (as `not_in:a,b`). */
  notIn: (values: readonly unknown[]): NotInRule => new NotInRule(values),
  /** One of a TypeScript enum's values (or an `as const` object's): `Rule.enum(Status)`, `.only([…])`, `.except([…])`. */
  enum: <E extends EnumLike>(type: E): EnumRule<E> => new EnumRule(type),
  /** An array holding every one of `values`. */
  contains: (values: readonly unknown[]): ContainsRule => new ContainsRule('contains', values),
  /** An array holding none of `values`. */
  doesntContain: (values: readonly unknown[]): ContainsRule => new ContainsRule('doesnt_contain', values),
  /** `required` when the condition (or the callback) holds. */
  requiredIf: (condition: boolean | (() => boolean)): ConditionalRule => new ConditionalRule('required', condition),
  /** `exclude` when the condition (or the callback) holds; the key is optional, as `exclude_if` makes it. */
  excludeIf: (condition: boolean | (() => boolean)): ConditionalRule<{ presence: 'optional' }> =>
    new ConditionalRule<{ presence: 'optional' }>('exclude', condition),
  /** `prohibited` when the condition (or the callback) holds. */
  prohibitedIf: (condition: boolean | (() => boolean)): ConditionalRule => new ConditionalRule('prohibited', condition),
  /** `rules` when the condition (or the callback, given the data) holds, else `defaultRules`. */
  when: (condition: boolean | ((data: Record<string, unknown>) => boolean), rules: RuleSet, defaultRules: RuleSet = []): ConditionalRules =>
    new ConditionalRules(condition, rules, defaultRules),
  /** `rules` unless the condition (or the callback, given the data) holds, else `defaultRules`. */
  unless: (condition: boolean | ((data: Record<string, unknown>) => boolean), rules: RuleSet, defaultRules: RuleSet = []): ConditionalRules =>
    new ConditionalRules(condition, rules, defaultRules, true),
  /** `array`, or with keys `array:name,email` (an object whose keys are among those named). */
  array: <const K extends string = never>(keys: readonly K[] = []): ArrayRule<K> => new ArrayRule<K>(keys),
  /** The dimensions rule: `Rule.dimensions().maxWidth(1000).ratio(3 / 2)`, or `Rule.dimensions({ min_width: 100 })`. */
  dimensions: (constraints: DimensionConstraints = {}): DimensionsRule => new DimensionsRule(constraints),
  unique: (table: string, column?: string): UniqueRule => new UniqueRule(table, column),
  exists: (table: string, column?: string): ExistsRule => new ExistsRule(table, column),
  /** Laravel's Password::defaults(): the application's password rule (at least 8 characters unless PasswordRule.defaults() changed it). */
  password: (): PasswordRule => PasswordRule.defaults(),
}
