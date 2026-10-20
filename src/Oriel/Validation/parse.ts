import type { ValidationRule } from '@orieljs/contracts'
import { Arr } from '@orieljs/support'

/** Everything a single rule needs to validate one concrete field. */
export interface RuleContext {
  /** The concrete, wildcard-expanded field path, e.g. "items.1.name". */
  attribute: string
  /** True when `attribute` came from expanding a wildcard pattern such as "items.*.email". */
  expandedFromWildcard?: boolean
  value: unknown
  parameters: string[]
  data: Record<string, unknown>
  /** Every named rule attached to this field (for size-type resolution: numeric/array/file/string). */
  ruleNames: string[]
  /** The rule key as written, e.g. "items.*.email" (distinct reads every row of it). */
  pattern?: string
  /**
   * What the rules keep for one validation pass, such as every row a wildcard names: each pass starts with an empty
   * one, so nothing outlives the data it was read from. Absent when a rule runs on its own.
   */
  cache?: Map<string, unknown>
  /** The parameters of rule `name` on `field` (a concrete path), or undefined when that field has no such rule. */
  getRule?(field: string, name: string): string[] | undefined
  /** How a message names `field`: its custom attribute, else the humanized key. */
  displayName?(field: string): string
}

export interface BuiltinRule {
  validate(ctx: RuleContext): boolean | Promise<boolean>
  /** Which DEFAULT_MESSAGES key to use, e.g. `max.${sizeType}`. Most rules return a constant name. */
  messageKey(ctx: RuleContext): string
  /** Extra :placeholder substitutions beyond :attribute (e.g. :max, :other, :values). */
  replacements?(ctx: RuleContext): Record<string, string>
  /** Used when messageKey() isn't in DEFAULT_MESSAGES (e.g. an extend()ed rule with a custom message). */
  defaultMessage?: string
  /** An extend()ed rule's own message: it wins over the default lines, as Laravel's fallback messages do. */
  message?: string
  /** Runs even when the value is missing, blank, or null under nullable (the required* family, and accepted); a failure stops the field. */
  implicit?: boolean
  /**
   * An exclude rule (`exclude`, `exclude_if`, …): it always runs, and when validate() returns false the field and its
   * children are skipped from then on and left out of the validated data, with no message.
   */
  excludes?: boolean
}

export type ParsedRule =
  | { kind: 'named'; name: string; parameters: string[] }
  | { kind: 'object'; rule: ValidationRule }

function splitParameters(name: string, raw: string): string[] {
  // regex/not_regex parameters are never comma-split, so a pattern containing a comma survives intact.
  return name === 'regex' || name === 'not_regex' ? [raw] : raw.split(',')
}

function splitOnce(value: string, separator: string): [string, string | undefined] {
  const index = value.indexOf(separator)
  return index === -1 ? [value, undefined] : [value.slice(0, index), value.slice(index + 1)]
}

/**
 * A rule object that stands for string rules (Rule.requiredIf(), Rule.when(), Rule.array(), …), as Laravel's
 * ValidationRuleParser reads them: the rules expandRules() returns, given the data, take its place.
 */
export interface ExpandingRule extends ValidationRule {
  expandRules(data: Record<string, unknown>): string | ReadonlyArray<string | ValidationRule>
}

function isExpandingRule(item: unknown): item is ExpandingRule {
  return typeof item === 'object' && item !== null && typeof (item as Partial<ExpandingRule>).expandRules === 'function'
}

export function parseRuleSpec(spec: string | ReadonlyArray<string | ValidationRule>, data: Record<string, unknown> = {}): ParsedRule[] {
  const items = typeof spec === 'string' ? spec.split('|') : spec
  return items
    .filter((item) => item !== '')
    .flatMap((item): ParsedRule[] => {
      if (isExpandingRule(item)) return parseRuleSpec(item.expandRules(data), data)
      if (typeof item !== 'string') return [{ kind: 'object', rule: item }]
      const [name, raw] = splitOnce(item, ':')
      return [{ kind: 'named', name, parameters: raw === undefined ? [] : splitParameters(name, raw) }]
    })
}

/**
 * Laravel's definition of "empty" for the required family (validateRequired()): null, undefined, text that is blank
 * once trimmed, an empty array and an empty plain object (a JSON object is a PHP array). false and 0 are NOT empty.
 */
export function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value)
    return (proto === Object.prototype || proto === null) && Object.keys(value).length === 0
  }
  return false
}

/** Duck-types Contracts/Http's UploadedFile without importing @orieljs/http. */
export function isUploadedFileLike(value: unknown): value is {
  clientName: string
  mimeType: string
  size: number
  extension(): string
  arrayBuffer(): Promise<ArrayBuffer>
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).clientName === 'string' &&
    typeof (value as Record<string, unknown>).arrayBuffer === 'function'
  )
}

/**
 * Keys that must never be followed or written when walking user input: assigning through them reaches
 * Object.prototype (or a constructor) instead of a plain data slot. Mirrors the guard in Arr.set.
 */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor'])

/**
 * Expands a `*`-wildcard rule pattern (e.g. "items.*.name") into every concrete path present in `data`
 * (e.g. ["items.0.name", "items.1.name"]). A pattern with no `*` is returned unchanged. A `*` segment whose
 * container is missing, not an array and not a plain object expands to nothing for that branch, so every reported
 * error is keyed by a concrete path, never the literal pattern. Object keys in UNSAFE_KEYS are
 * treated as absent, so a JSON body like {"items":{"__proto__":{...}}} never yields a path through the prototype.
 */
export function expandWildcardKeys(pattern: string, data: Record<string, unknown>): string[] {
  const segments = pattern.split('.')
  let paths = ['']
  for (const segment of segments) {
    const next: string[] = []
    for (const base of paths) {
      const prefix = base === '' ? '' : `${base}.`
      if (segment !== '*') {
        next.push(`${prefix}${segment}`)
        continue
      }
      const container = Arr.get<unknown>(data, base === '' ? undefined : base)
      if (Array.isArray(container)) {
        container.forEach((_, index) => next.push(`${prefix}${index}`))
      } else if (container !== null && typeof container === 'object') {
        Object.keys(container)
          .filter((key) => !UNSAFE_KEYS.has(key))
          .forEach((key) => next.push(`${prefix}${key}`))
      }
    }
    paths = next
  }
  return paths
}
