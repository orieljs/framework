import type { Rules, Validator } from '@orieljs/contracts'
import { Arr } from '@orieljs/support'
import { UnknownValidationRuleError, ValidationErrorImpl } from './errors'
import { MessageBagImpl } from './MessageBag'
import { BuiltinRuleObject } from './Rule'
import { applyReplacements, DEFAULT_MESSAGES, defaultAttributeName } from './messages'
import type { BuiltinRule, ParsedRule, RuleContext } from './parse'
import { expandWildcardKeys, parseRuleSpec, UNSAFE_KEYS } from './parse'

const SKIPPED_MODIFIERS = new Set(['bail', 'nullable', 'sometimes'])

/**
 * Rebuilds a nested structure from flat dot-paths, the way Laravel's validated() does for wildcard fields.
 * `Arr.undot` (from @orieljs/support) always builds plain objects; it can't know "items.0"/"items.1" should
 * become an array. This walks the same way, then promotes any container it created itself whose keys are exactly
 * "0", "1", "2", … in order into a real array. Leaf values copied from the input (a Date, an uploaded file, an
 * object that happens to have "0"/"1" keys) are returned untouched, by identity. A path with a segment in
 * UNSAFE_KEYS is dropped, so nothing can be written through to Object.prototype. The input is never mutated.
 */
function buildNested(flat: Record<string, unknown>): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  const created = new Set<object>([root])
  for (const [path, value] of Object.entries(flat)) {
    const parts = path.split('.')
    if (parts.some((part) => UNSAFE_KEYS.has(part))) continue
    let current = root
    for (const part of parts.slice(0, -1)) {
      const existing = Object.hasOwn(current, part) ? current[part] : undefined
      if (typeof existing === 'object' && existing !== null && created.has(existing)) {
        current = existing as Record<string, unknown>
        continue
      }
      const container = cloneContainer(existing)
      created.add(container)
      current[part] = container
      current = container
    }
    current[parts.at(-1)!] = value
  }
  return arrayify(root, created) as Record<string, unknown>
}

function isPlainContainer(value: unknown): value is Record<string, unknown> {
  if (Array.isArray(value)) return true
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * A fresh container to write a child path into. When a parent key was already copied from the input (rules on both
 * "user" and "user.name"), its plain contents are kept (Laravel returns the whole parent) but copied, so the input
 * is never mutated. Anything else (missing, a scalar, a class instance) starts empty.
 */
function cloneContainer(existing: unknown): Record<string, unknown> {
  const container: Record<string, unknown> = {}
  if (!isPlainContainer(existing)) return container
  for (const [key, value] of Object.entries(existing)) {
    if (!UNSAFE_KEYS.has(key)) container[key] = value
  }
  return container
}

function arrayify(node: unknown, created: ReadonlySet<object>): unknown {
  if (node === null || typeof node !== 'object' || !created.has(node)) return node
  const entries = Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, arrayify(v, created)] as const)
  const keys = entries.map(([k]) => k)
  const isArrayLike = keys.length > 0 && keys.every((k, i) => k === String(i))
  return isArrayLike ? entries.map(([, v]) => v) : Object.fromEntries(entries)
}

/**
 * Runs each field's rules the way Laravel's Validator does:
 * - a missing key, or a string that is blank after trimming, only runs implicit rules (the required* family and
 *   accepted); every other rule, including ValidationRule objects, is skipped for it;
 * - an explicit null runs every rule unless the field is `nullable` (then only implicit rules run), so
 *   `{ age: null }` still fails `integer`;
 * - `sometimes` skips a missing field entirely;
 * - a field stops validating after its first failure under `bail`, or after any implicit rule fails.
 */
export class ValidatorImpl implements Validator {
  private bag: MessageBagImpl | undefined
  private ranPromise: Promise<boolean> | undefined
  private readonly afterCallbacks: Array<(validator: Validator) => void | Promise<void>> = []

  constructor(
    private readonly data: Record<string, unknown>,
    private readonly rules: Rules,
    private readonly customMessages: Record<string, string>,
    private readonly customAttributes: Record<string, string>,
    private readonly registry: Record<string, BuiltinRule>,
    private readonly errorBagName = 'default',
  ) {}

  after(callback: (validator: Validator) => void | Promise<void>): this {
    this.afterCallbacks.push(callback)
    return this
  }

  /** Not part of the Validator contract — lets an after() hook add a failure (MessageBag itself is read-only). */
  fail(field: string, message: string): void {
    this.bag ??= new MessageBagImpl()
    this.bag.add(field, message)
  }

  async passes(): Promise<boolean> {
    this.ranPromise ??= this.run()
    return this.ranPromise
  }

  async fails(): Promise<boolean> {
    return !(await this.passes())
  }

  errors(): MessageBagImpl {
    return this.bag ?? new MessageBagImpl()
  }

  async validated<T = Record<string, unknown>>(): Promise<T> {
    if (!(await this.passes())) throw new ValidationErrorImpl(this.bag!.toObject(), this.errorBagName)
    const flat: Record<string, unknown> = {}
    for (const pattern of Object.keys(this.rules)) {
      for (const field of this.fieldsFor(pattern)) {
        if (Arr.has(this.data, field)) flat[field] = Arr.get(this.data, field)
      }
    }
    return buildNested(flat) as T
  }

  private fieldsFor(pattern: string): string[] {
    return pattern.includes('*') ? expandWildcardKeys(pattern, this.data) : [pattern]
  }

  private async run(): Promise<boolean> {
    this.bag = new MessageBagImpl()

    for (const [pattern, spec] of Object.entries(this.rules)) {
      const parsed = parseRuleSpec(spec)
      const names = parsed.filter((r): r is Extract<ParsedRule, { kind: 'named' }> => r.kind === 'named').map((r) => r.name)
      const bail = names.includes('bail')
      const nullable = names.includes('nullable')
      const sometimes = names.includes('sometimes')

      for (const field of this.fieldsFor(pattern)) {
        const present = Arr.has(this.data, field)
        if (sometimes && !present) continue

        const value = Arr.get(this.data, field)
        const isNull = value === null || value === undefined
        const isBlank = typeof value === 'string' && value.trim() === ''

        for (const rule of parsed) {
          if (rule.kind === 'named' && SKIPPED_MODIFIERS.has(rule.name)) continue
          const implicit = rule.kind === 'named' && (this.registry[rule.name]?.implicit ?? false)
          // Laravel's presentOrRuleIsImplicit: a missing key or a blank string only runs implicit rules.
          if (!implicit && (!present || isBlank)) continue
          // Laravel's isNotNullIfMarkedAsNullable: nullable + null only runs implicit rules.
          if (!implicit && nullable && isNull) continue

          const messages = await this.runRule(rule, field, pattern, value, names)
          if (messages.length > 0) {
            for (const message of messages) this.bag.add(field, message)
            // Laravel's shouldStopValidating: bail stops at the first failure; a failed implicit rule always stops.
            if (bail || implicit) break
          }
        }
      }
    }

    for (const callback of this.afterCallbacks) await callback(this)
    return this.bag.isEmpty()
  }

  private async runRule(
    rule: ParsedRule,
    field: string,
    pattern: string,
    value: unknown,
    ruleNames: string[],
  ): Promise<string[]> {
    const expanded = pattern.includes('*')
    if (rule.kind === 'object') {
      if (rule.rule instanceof BuiltinRuleObject) {
        if (await rule.rule.passes(field, value, this.data, expanded)) return []
        const ctx = { attribute: field, expandedFromWildcard: expanded, value, parameters: [], data: this.data, ruleNames }
        return [this.failureMessage(rule.rule.ruleName, this.registry[rule.rule.ruleName], ctx, pattern)]
      }
      // Every fail() call is a message, as with Laravel's invokable rules (Rule.password() reports each failed check).
      const failures: string[] = []
      await rule.rule.validate(field, value, (message) => void failures.push(message), this.data)
      return failures
    }

    const builtin = this.registry[rule.name]
    if (!builtin) throw new UnknownValidationRuleError(rule.name)

    const ctx = { attribute: field, expandedFromWildcard: expanded, value, parameters: rule.parameters, data: this.data, ruleNames }
    if (await builtin.validate(ctx)) return []
    return [this.failureMessage(rule.name, builtin, ctx, pattern)]
  }

  /** Custom message (concrete field, then wildcard pattern, then rule name) or the default, with :attribute filled. */
  private failureMessage(name: string, builtin: BuiltinRule | undefined, ctx: RuleContext, pattern: string): string {
    const field = ctx.attribute
    const template =
      this.customMessages[`${field}.${name}`] ??
      this.customMessages[`${pattern}.${name}`] ??
      this.customMessages[name] ??
      builtin?.message ??
      DEFAULT_MESSAGES[builtin?.messageKey(ctx) ?? name] ??
      builtin?.defaultMessage ??
      'The :attribute field is invalid.'

    const display = this.customAttributes[field] ?? this.customAttributes[pattern] ?? defaultAttributeName(field)
    return applyReplacements(template, { attribute: display, ...(builtin?.replacements?.(ctx) ?? {}) })
  }
}
