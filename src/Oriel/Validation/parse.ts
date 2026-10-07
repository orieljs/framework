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

export function parseRuleSpec(spec: string | ReadonlyArray<string | ValidationRule>): ParsedRule[] {
  const items = typeof spec === 'string' ? spec.split('|') : spec
  return items
    .filter((item) => item !== '')
    .map((item): ParsedRule => {
      if (typeof item !== 'string') return { kind: 'object', rule: item }
      const [name, raw] = splitOnce(item, ':')
      return { kind: 'named', name, parameters: raw === undefined ? [] : splitParameters(name, raw) }
    })
}

/** Laravel's definition of "empty" for the required family: null, undefined, '' and []. false and 0 are NOT empty. */
export function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value === ''
  if (Array.isArray(value)) return value.length === 0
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
 * container is missing, not an array and not a plain object expands to nothing for that branch (Review Focus #4:
 * every reported error is keyed by a concrete path, never the literal pattern). Object keys in UNSAFE_KEYS are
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
