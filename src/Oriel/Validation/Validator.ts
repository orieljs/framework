import type { InferValidatedType, Rules, Validator } from '@orieljs/contracts'
import { Arr, ValidatedInput } from '@orieljs/support'
import { UnknownValidationRuleError, ValidationErrorImpl } from './errors'
import { MessageBagImpl } from './MessageBag'
import { BuiltinRuleObject } from './Rule'
import { applyReplacements, DEFAULT_MESSAGES, defaultAttributeName } from './messages'
import type { BuiltinRule, ParsedRule, RuleContext } from './parse'
import { expandWildcardKeys, parseRuleSpec, UNSAFE_KEYS } from './parse'

/** The flags a rule list may carry: they change how the other rules run, and aren't rules themselves. */
export const RULE_FLAGS = ['bail', 'nullable', 'sometimes'] as const
const SKIPPED_MODIFIERS = new Set<string>(RULE_FLAGS)

/**
 * Laravel's dependentRules: the rules whose parameters name other fields. Under a wildcard their `*`s are filled with
 * the row's keys, so `items.*.ends_at: 'after:items.*.starts_at'` compares each row with its own start.
 */
const DEPENDENT_RULES: ReadonlySet<string> = new Set([
  'after', 'after_or_equal', 'before', 'before_or_equal', 'confirmed', 'different', 'exclude_if', 'exclude_unless',
  'exclude_with', 'exclude_without', 'gt', 'gte', 'lt', 'lte', 'accepted_if', 'declined_if', 'required_if',
  'required_if_accepted', 'required_if_declined', 'required_unless', 'required_with', 'required_with_all',
  'required_without', 'required_without_all', 'present_if', 'present_unless', 'present_with', 'present_with_all',
  'prohibited', 'prohibited_if', 'prohibited_if_accepted', 'prohibited_if_declined', 'prohibited_unless', 'prohibits',
  'missing_if', 'missing_unless', 'missing_with', 'missing_with_all', 'same', 'unique',
])

/** The keys a field's wildcards matched: `items.*.tags.*` and `items.2.tags.0` → ['2', '0']. */
function wildcardKeys(pattern: string, field: string): string[] {
  const fieldSegments = field.split('.')
  return pattern.split('.').flatMap((segment, index) => (segment === '*' ? [fieldSegments[index] ?? '*'] : []))
}

/** Fills each `*` of each parameter with the row's keys, in order (Laravel's replaceAsterisksInParameters). */
function fillWildcards(parameters: string[], keys: string[]): string[] {
  if (keys.length === 0) return parameters
  return parameters.map((parameter) => {
    let index = 0
    return parameter.replace(/\*/g, () => keys[index++] ?? '*')
  })
}

function patternMatcher(pattern: string): RegExp {
  return new RegExp(`^${pattern.split('.').map((segment) => (segment === '*' ? '[^.]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('\\.')}$`)
}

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

/** Marks a list item an exclude rule took out, until the validated data is built (then the item is dropped). */
const EXCLUDED = Symbol('excluded')

/**
 * The data without the excluded paths, as Laravel's removeAttribute() leaves it. Only the plain containers along each
 * path are copied (the input is never mutated); a list item becomes EXCLUDED so the other items keep their indexes
 * while the validated data is built.
 */
function withoutPaths(data: Record<string, unknown>, paths: Iterable<string>): Record<string, unknown> {
  const root: Record<string, unknown> = { ...data }
  const copies = new Set<object>([root])
  for (const path of paths) {
    const parts = path.split('.')
    const leaf = parts.pop()!
    let node: Record<string, unknown> | undefined = root
    for (const part of parts) {
      const child: unknown = Object.hasOwn(node, part) ? node[part] : undefined
      if (!isPlainContainer(child)) {
        node = undefined
        break
      }
      const copy = copies.has(child) ? child : ((Array.isArray(child) ? [...child] : { ...child }) as Record<string, unknown>)
      copies.add(copy)
      node[part] = copy
      node = copy
    }
    if (node === undefined || !Object.hasOwn(node, leaf)) continue
    if (Array.isArray(node)) node[Number(leaf)] = EXCLUDED
    else delete node[leaf]
  }
  return root
}

/**
 * Drops the EXCLUDED marks from the validated data (only containers it built or copied can hold one): a list closes
 * up, and an object built from a sparse match loses the key.
 */
function dropExcluded(node: unknown, seen = new Set<unknown>()): void {
  if (typeof node !== 'object' || node === null || seen.has(node)) return
  seen.add(node)
  if (Array.isArray(node)) {
    // In place, without spreading the list into a call (Node's stack can't take a list of 150,000 or so).
    if (node.includes(EXCLUDED)) {
      let kept = 0
      for (const item of node) if (item !== EXCLUDED) node[kept++] = item
      node.length = kept
    }
  } else if (isPlainContainer(node)) {
    for (const [key, value] of Object.entries(node)) if (value === EXCLUDED) delete node[key]
  }
  if (isPlainContainer(node)) for (const value of Object.values(node)) dropExcluded(value, seen)
}

/**
 * A node of the excluded paths' tree: a run of whole segments (joined by dots), the runs that follow it keyed by their
 * first segment, and whether an excluded path ends here. A run holds every segment no other path branches from, so
 * the tree keeps a node or two per excluded path however many dots the paths hold.
 */
interface ExcludedRun {
  run: string
  readonly next: Map<string, ExcludedRun>
  excluded: boolean
}

/** Where the segment of `path` that starts at `start` ends: the next dot, else the end of the path. */
function segmentEnd(path: string, start: number): number {
  const dot = path.indexOf('.', start)
  return dot === -1 ? path.length : dot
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
export class ValidatorImpl<R extends Rules = Rules> implements Validator<R> {
  private bag: MessageBagImpl | undefined
  private ranPromise: Promise<boolean> | undefined
  private readonly afterCallbacks: Array<(validator: Validator) => void | Promise<void>> = []
  private parsedRules: Map<string, ParsedRule[]> | undefined
  /** The fields an exclude rule took out (with their children). */
  private readonly excluded = new Set<string>()
  /** The same fields as a tree of segment runs from the root, so a lookup reads the field once. */
  private readonly excludedRuns: ExcludedRun = { run: '', next: new Map(), excluded: false }
  /** What the rules keep while one pass runs (RuleContext.cache); a new pass starts with a new one. */
  private cache = new Map<string, unknown>()
  private stopsOnFirstFailure = false

  constructor(
    private readonly data: Record<string, unknown>,
    private readonly rules: R,
    private readonly customMessages: Record<string, string>,
    private readonly customAttributes: Record<string, string>,
    private readonly registry: Record<string, BuiltinRule>,
    private readonly errorBagName = 'default',
  ) {}

  after(callback: (validator: Validator) => void | Promise<void>): this {
    this.afterCallbacks.push(callback)
    return this
  }

  /** Laravel's stopOnFirstFailure(): once a field has failed, no other field is validated; after() callbacks still run. */
  stopOnFirstFailure(stop = true): this {
    this.stopsOnFirstFailure = stop
    return this
  }

  /** Lets an after() hook add a failure. */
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

  async validated<T = InferValidatedType<R>>(): Promise<T> {
    if (!(await this.passes())) throw new ValidationErrorImpl(this.bag!.toObject(), this.errorBagName)
    const data = this.excluded.size === 0 ? this.data : withoutPaths(this.data, this.excluded)
    const flat: Record<string, unknown> = {}
    for (const pattern of Object.keys(this.rules)) {
      for (const field of this.fieldsFor(pattern)) {
        if (!this.isExcluded(field) && Arr.has(data, field)) flat[field] = Arr.get(data, field)
      }
    }
    // An excluded list item keeps its index until the list is built, so the list's indexes stay 0..n-1 and it is
    // still built as a list, then closes up.
    for (const path of this.excluded) {
      const parent = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : undefined
      if (parent === undefined || this.isExcluded(parent) || !Arr.has(this.data, path)) continue
      if (Array.isArray(Arr.get(this.data, parent))) flat[path] = EXCLUDED
    }
    const nested = buildNested(flat)
    if (this.excluded.size > 0) dropExcluded(nested)
    return nested as T
  }

  /** validated() as a ValidatedInput, for `only()`, `except()` and `merge()`. */
  async safe(): Promise<ValidatedInput<InferValidatedType<R>>> {
    return new ValidatedInput(await this.validated<InferValidatedType<R>>())
  }

  /** Takes the field (with its children) out of validation and of the validated data. */
  private exclude(field: string): void {
    this.excluded.add(field)
    let node = this.excludedRuns
    for (let start = 0; ; ) {
      const first = field.slice(start, segmentEnd(field, start))
      let next = node.next.get(first)
      if (next === undefined) {
        node.next.set(first, { run: field.slice(start), next: new Map(), excluded: true })
        return
      }
      // The whole segments the run and the field share from `start`: at least the first one.
      let same = 0
      while (same < next.run.length && start + same < field.length && next.run[same] === field[start + same]) same++
      const runEnds = same === next.run.length || next.run[same] === '.'
      const fieldEnds = start + same === field.length || field[start + same] === '.'
      if (!runEnds || !fieldEnds) same = next.run.lastIndexOf('.', same - 1)
      if (same < next.run.length) {
        // The field ends or turns off inside the run: split the run after the segments they share.
        const rest = next.run.slice(same + 1)
        const shared: ExcludedRun = { run: next.run.slice(0, same), next: new Map([[rest.slice(0, segmentEnd(rest, 0)), next]]), excluded: false }
        next.run = rest
        node.next.set(first, shared)
        next = shared
      }
      start += same
      if (start === field.length) {
        next.excluded = true
        return
      }
      node = next
      start++
    }
  }

  /**
   * Laravel's shouldBeExcluded(): the field, or one of its parents, was taken out by an exclude rule. The field's
   * segments are followed from the root (so `user` takes out `user.name`, not `username`) and each is read once,
   * however many fields were excluded and however many dots the field holds.
   */
  private isExcluded(field: string): boolean {
    if (this.excluded.size === 0) return false
    let node = this.excludedRuns
    for (let start = 0; ; ) {
      const next = node.next.get(field.slice(start, segmentEnd(field, start)))
      if (next === undefined) return false
      const end = start + next.run.length
      // The run must be the field's next whole segments, not the start of a longer segment.
      if (!field.startsWith(next.run, start) || (end < field.length && field[end] !== '.')) return false
      if (next.excluded) return true
      if (end === field.length) return false
      node = next
      start = end + 1
    }
  }

  private fieldsFor(pattern: string): string[] {
    return pattern.includes('*') ? expandWildcardKeys(pattern, this.data) : [pattern]
  }

  private parsed(): Map<string, ParsedRule[]> {
    this.parsedRules ??= new Map(Object.entries(this.rules).map(([pattern, spec]) => [pattern, parseRuleSpec(spec, this.data)]))
    return this.parsedRules
  }

  /** The rule key a concrete field falls under: itself, else the first wildcard key that matches it. */
  private patternOf(field: string): string | undefined {
    const parsed = this.parsed()
    if (parsed.has(field)) return field
    for (const pattern of parsed.keys()) if (pattern.includes('*') && patternMatcher(pattern).test(field)) return pattern
    return undefined
  }

  /** Laravel's getRule(): the parameters of rule `name` on `field`, or undefined when the field has no such rule. */
  private ruleParameters(field: string, name: string): string[] | undefined {
    const pattern = this.patternOf(field)
    const rule = pattern === undefined ? undefined : this.parsed().get(pattern)!.find((r) => r.kind === 'named' && r.name === name)
    return rule?.kind === 'named' ? rule.parameters : undefined
  }

  /** Laravel's getDisplayableAttribute(): a custom attribute for the field or its rule key, else the humanized key. */
  private displayName(field: string): string {
    const pattern = this.patternOf(field)
    return this.customAttributes[field] ?? (pattern === undefined ? undefined : this.customAttributes[pattern]) ?? defaultAttributeName(field)
  }

  private context(field: string, pattern: string, value: unknown, parameters: string[], ruleNames: string[]): RuleContext {
    return {
      attribute: field,
      expandedFromWildcard: pattern.includes('*'),
      value,
      parameters,
      data: this.data,
      ruleNames,
      pattern,
      cache: this.cache,
      getRule: (other, name) => this.ruleParameters(other, name),
      displayName: (other) => this.displayName(other),
    }
  }

  private async run(): Promise<boolean> {
    this.bag = new MessageBagImpl()
    this.cache = new Map()

    fields: for (const [pattern, parsed] of this.parsed()) {
      const names = parsed.filter((r): r is Extract<ParsedRule, { kind: 'named' }> => r.kind === 'named').map((r) => r.name)
      const bail = names.includes('bail')
      const nullable = names.includes('nullable')
      const sometimes = names.includes('sometimes')

      for (const field of this.fieldsFor(pattern)) {
        if (this.isExcluded(field)) continue
        if (this.stopsOnFirstFailure && !this.bag.isEmpty()) break fields
        const present = Arr.has(this.data, field)
        if (sometimes && !present) continue

        const value = Arr.get(this.data, field)
        const isNull = value === null || value === undefined
        const isBlank = typeof value === 'string' && value.trim() === ''

        for (const rule of parsed) {
          if (rule.kind === 'named' && SKIPPED_MODIFIERS.has(rule.name)) continue
          const builtin = rule.kind === 'named' ? this.registry[rule.name] : undefined
          // Laravel's isValidatable(): an exclude rule always runs; failing it takes the field out, with no message.
          if (builtin?.excludes) {
            if (!(await this.passesExcludeRule(rule as Extract<ParsedRule, { kind: 'named' }>, builtin, field, pattern, value, names))) {
              this.exclude(field)
              break
            }
            continue
          }
          const implicit = builtin?.implicit ?? false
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

  private async passesExcludeRule(
    rule: Extract<ParsedRule, { kind: 'named' }>,
    builtin: BuiltinRule,
    field: string,
    pattern: string,
    value: unknown,
    ruleNames: string[],
  ): Promise<boolean> {
    return builtin.validate(this.context(field, pattern, value, fillWildcards(rule.parameters, wildcardKeys(pattern, field)), ruleNames))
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
        if (await rule.rule.passes(field, value, this.data, expanded, ruleNames)) return []
        const ctx = this.context(field, pattern, value, rule.rule.messageParameters(), ruleNames)
        return [this.failureMessage(rule.rule.ruleName, this.registry[rule.rule.ruleName], ctx, pattern)]
      }
      // Every fail() call is a message, as with Laravel's invokable rules (Rule.password() reports each failed check),
      // with :attribute replaced as in a built-in rule's message.
      const failures: string[] = []
      const attribute = this.displayName(field)
      await rule.rule.validate(field, value, (message) => void failures.push(applyReplacements(message, { attribute })), this.data)
      return failures
    }

    const builtin = this.registry[rule.name]
    if (!builtin) throw new UnknownValidationRuleError(rule.name)

    const parameters = DEPENDENT_RULES.has(rule.name) ? fillWildcards(rule.parameters, wildcardKeys(pattern, field)) : rule.parameters
    const ctx = this.context(field, pattern, value, parameters, ruleNames)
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
