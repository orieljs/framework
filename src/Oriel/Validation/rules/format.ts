import { Arr } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { InvalidRuleParameterError } from '../errors'
import { defaultAttributeName } from '../messages'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ALPHA_RE = /^[A-Za-z]+$/
const ALPHA_NUM_RE = /^[A-Za-z0-9]+$/
const ALPHA_DASH_RE = /^[A-Za-z0-9_-]+$/
const ACCEPTED_VALUES: unknown[] = ['yes', 'on', 1, '1', true, 'true']

function compileRegex(raw: string): RegExp {
  const match = /^\/(.*)\/([a-z]*)$/.exec(raw)
  try {
    return match ? new RegExp(match[1]!, match[2]) : new RegExp(raw)
  } catch (error) {
    throw new InvalidRuleParameterError('regex', raw, error instanceof Error ? error.message : String(error))
  }
}

/**
 * Shapes a string must have before it counts as a date. Date.parse alone is far too lenient (V8 reads "1" as the
 * year 2001), so a value needs an ISO date, a slashed/dotted/dashed day-month-year, or a month name with a number.
 */
const DATE_SHAPES = [
  /^\d{4}-\d{1,2}-\d{1,2}(?:[T\s].*)?$/,
  /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?:\s.*)?$/,
  /^(?=.*\d).*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i,
]
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Parses a user-supplied date string to epoch milliseconds, or NaN. A bare YYYY-MM-DD means local midnight, like
 * PHP's strtotime, so it compares sensibly against `today`/`tomorrow`.
 */
function parseDate(value: string): number {
  const trimmed = value.trim()
  if (!DATE_SHAPES.some((shape) => shape.test(trimmed))) return Number.NaN
  const dateOnly = DATE_ONLY_RE.exec(trimmed)
  if (dateOnly) {
    const [, y, m, d] = dateOnly.map(Number) as [number, number, number, number]
    const local = new Date(y, m - 1, d)
    return local.getMonth() === m - 1 && local.getDate() === d ? local.getTime() : Number.NaN
  }
  return Date.parse(trimmed)
}

function startOfDay(offsetDays: number): number {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + offsetDays)
  return date.getTime()
}

const RELATIVE_RE = /^([+-]\d+)\s*(second|minute|hour|day|week|month|year)s?$/i

/** strtotime's keywords (today, tomorrow, yesterday, now) and "+N unit"/"-N unit" offsets from now, or undefined. */
function relativeDate(param: string): number | undefined {
  switch (param.trim().toLowerCase()) {
    case 'now':
      return Date.now()
    case 'today':
      return startOfDay(0)
    case 'tomorrow':
      return startOfDay(1)
    case 'yesterday':
      return startOfDay(-1)
  }
  const match = RELATIVE_RE.exec(param.trim())
  if (!match) return undefined
  const amount = Number(match[1])
  const date = new Date()
  switch (match[2]!.toLowerCase()) {
    case 'second':
      date.setSeconds(date.getSeconds() + amount)
      break
    case 'minute':
      date.setMinutes(date.getMinutes() + amount)
      break
    case 'hour':
      date.setHours(date.getHours() + amount)
      break
    case 'day':
      date.setDate(date.getDate() + amount)
      break
    case 'week':
      date.setDate(date.getDate() + amount * 7)
      break
    case 'month':
      date.setMonth(date.getMonth() + amount)
      break
    case 'year':
      date.setFullYear(date.getFullYear() + amount)
      break
  }
  return date.getTime()
}

/** An attribute path such as "starts_at" or "event.starts_at". */
const FIELD_REFERENCE_RE = /^[A-Za-z_][\w-]*(?:\.[\w-]+)*$/

/**
 * Resolves a before/after parameter, in order: another field's date value, a relative keyword/offset, a literal
 * date. A parameter shaped like a field name whose field is missing or not a date gives NaN (the user's value
 * fails). Anything else that can't be parsed is a mistake in the rule itself, so it throws a 'Server' error
 * instead of blaming the user's input.
 */
function resolveDateParam(rule: string, param: string, data: Record<string, unknown>): number {
  const fieldValue = Arr.get<unknown>(data, param)
  if (typeof fieldValue === 'string') {
    const parsed = parseDate(fieldValue)
    if (!Number.isNaN(parsed)) return parsed
  }
  const relative = relativeDate(param)
  if (relative !== undefined) return relative
  const literal = parseDate(param)
  if (!Number.isNaN(literal)) return literal
  if (FIELD_REFERENCE_RE.test(param)) return Number.NaN
  throw new InvalidRuleParameterError(rule, param, 'expected a date, today/tomorrow/yesterday/now, "+N unit", or a field name')
}

function compareDate(ctx: RuleContext, rule: 'before' | 'after'): boolean {
  const target = resolveDateParam(rule, ctx.parameters[0] ?? '', ctx.data)
  if (typeof ctx.value !== 'string') return false
  const value = parseDate(ctx.value)
  if (Number.isNaN(value) || Number.isNaN(target)) return false
  return rule === 'before' ? value < target : value > target
}

export const formatRules: Record<string, BuiltinRule> = {
  email: { validate: (ctx) => typeof ctx.value === 'string' && EMAIL_RE.test(ctx.value), messageKey: () => 'email' },
  url: {
    validate: (ctx) => {
      if (typeof ctx.value !== 'string') return false
      try {
        new URL(ctx.value)
        return true
      } catch {
        return false
      }
    },
    messageKey: () => 'url',
  },
  uuid: { validate: (ctx) => typeof ctx.value === 'string' && UUID_RE.test(ctx.value), messageKey: () => 'uuid' },
  alpha: { validate: (ctx) => typeof ctx.value === 'string' && ALPHA_RE.test(ctx.value), messageKey: () => 'alpha' },
  alpha_num: {
    validate: (ctx) => typeof ctx.value === 'string' && ALPHA_NUM_RE.test(ctx.value),
    messageKey: () => 'alpha_num',
  },
  alpha_dash: {
    validate: (ctx) => typeof ctx.value === 'string' && ALPHA_DASH_RE.test(ctx.value),
    messageKey: () => 'alpha_dash',
  },
  lowercase: {
    validate: (ctx) => (typeof ctx.value === 'string' || typeof ctx.value === 'number') && String(ctx.value).toLowerCase() === String(ctx.value),
    messageKey: () => 'lowercase',
  },
  uppercase: {
    validate: (ctx) => (typeof ctx.value === 'string' || typeof ctx.value === 'number') && String(ctx.value).toUpperCase() === String(ctx.value),
    messageKey: () => 'uppercase',
  },
  regex: {
    validate: (ctx) => typeof ctx.value === 'string' && compileRegex(ctx.parameters[0] ?? '').test(ctx.value),
    messageKey: () => 'regex',
  },
  confirmed: {
    validate: (ctx: RuleContext) => ctx.value === Arr.get(ctx.data, `${ctx.attribute}_confirmation`),
    messageKey: () => 'confirmed',
  },
  same: {
    validate: (ctx) => ctx.value === Arr.get(ctx.data, ctx.parameters[0] ?? ''),
    messageKey: () => 'same',
    replacements: (ctx) => ({ other: defaultAttributeName(ctx.parameters[0] ?? '') }),
  },
  different: {
    validate: (ctx) => ctx.value !== Arr.get(ctx.data, ctx.parameters[0] ?? ''),
    messageKey: () => 'different',
    replacements: (ctx) => ({ other: defaultAttributeName(ctx.parameters[0] ?? '') }),
  },
  accepted: { implicit: true, validate: (ctx) => ACCEPTED_VALUES.includes(ctx.value), messageKey: () => 'accepted' },
  digits: {
    validate: (ctx) =>
      typeof ctx.value !== 'object' && new RegExp(`^\\d{${ctx.parameters[0]}}$`).test(String(ctx.value)),
    messageKey: () => 'digits',
    replacements: (ctx) => ({ digits: ctx.parameters[0] ?? '' }),
  },
  date: {
    validate: (ctx) => typeof ctx.value === 'string' && !Number.isNaN(parseDate(ctx.value)),
    messageKey: () => 'date',
  },
  before: {
    validate: (ctx) => compareDate(ctx, 'before'),
    messageKey: () => 'before',
    replacements: (ctx) => ({ date: ctx.parameters[0] ?? '' }),
  },
  after: {
    validate: (ctx) => compareDate(ctx, 'after'),
    messageKey: () => 'after',
    replacements: (ctx) => ({ date: ctx.parameters[0] ?? '' }),
  },
}
