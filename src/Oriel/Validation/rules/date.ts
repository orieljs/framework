import { Arr } from '@orieljs/support'
import { assertSupportedFormat, matchesFormat, timestampWithFormat } from '../dates/phpFormat'
import { InvalidRuleParameterError } from '../errors'
import type { BuiltinRule, RuleContext } from '../parse'
import { displayName } from './dependent'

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

/** What PHP's is_numeric() and is_string() let through to Laravel's date comparisons (no booleans, arrays or NaN). */
type DateInput = string | number

const isDateInput = (value: unknown): value is DateInput =>
  typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))

/**
 * Resolves a before/after parameter, in order: another field's date value, a relative keyword/offset, a literal
 * date. A parameter shaped like a field name whose field is missing, null or not a date gives null, Laravel's "no
 * date" (compareDates() decides what that means). Anything else that can't be parsed is a mistake in the rule itself,
 * so it throws a 'Server' error instead of blaming the user's input.
 */
function resolveDateParam(ctx: RuleContext, rule: string, param: string, format: string | undefined): number | null {
  const fieldValue = Arr.get<unknown>(ctx.data, param)
  if (isDateInput(fieldValue)) {
    // Laravel's checkDateTimeOrder(): the other field is read with its own date_format, else this field's.
    const parsed = readDate(fieldValue, ctx.getRule?.(param, 'date_format')?.[0] ?? format)
    if (!Number.isNaN(parsed)) return parsed
  }
  const relative = relativeDate(param)
  if (relative !== undefined) return relative
  const literal = readDate(param, format)
  if (!Number.isNaN(literal)) return literal
  if (FIELD_REFERENCE_RE.test(param)) return null
  throw new InvalidRuleParameterError(rule, param, 'expected a date, today/tomorrow/yesterday/now, "+N unit", or a field name')
}

/**
 * A date read with the format when one is given and the value fits it, else as Laravel's getDateTime() reads it: a
 * number is seconds since the epoch (Carbon::parse()), text is read as the date rule reads it.
 */
function readDate(value: DateInput, format: string | undefined): number {
  if (format !== undefined) {
    const formatted = timestampWithFormat(format, String(value))
    if (!Number.isNaN(formatted)) return formatted
  }
  return typeof value === 'number' ? value * 1000 : parseDate(value)
}

type DateRule = 'before' | 'before_or_equal' | 'after' | 'after_or_equal' | 'date_equals'

const COMPARE: Record<DateRule, (value: number, target: number) => boolean> = {
  before: (value, target) => value < target,
  before_or_equal: (value, target) => value <= target,
  after: (value, target) => value > target,
  after_or_equal: (value, target) => value >= target,
  date_equals: (value, target) => value === target,
}

/**
 * Laravel's compareDates(): the value (text or a number) against the parameter (another field's date,
 * today/tomorrow/…, or a date). When the field has date_format, the value and a literal parameter are read with that
 * format.
 */
function compareDates(ctx: RuleContext, rule: DateRule): boolean {
  const format = ctx.getRule?.(ctx.attribute, 'date_format')?.[0]
  const param = ctx.parameters[0] ?? ''
  const target = resolveDateParam(ctx, rule, param, format)
  if (!isDateInput(ctx.value)) return false
  if (target === null && format !== undefined) {
    // checkDateTimeOrder(): an other field that is missing or null passes; one that holds something else fails.
    return Arr.get<unknown>(ctx.data, param) == null
  }
  const value = readDate(ctx.value, format)
  if (Number.isNaN(value)) return false
  if (target === null) {
    // compare() with a null date: PHP compares the value's timestamp with null as booleans (true unless it is 0).
    return COMPARE[rule](Math.trunc(value / 1000) === 0 ? 0 : 1, 0)
  }
  return COMPARE[rule](value, target)
}

/**
 * Laravel's replaceBefore(): `:date` is the parameter as written when it reads as a date (a keyword, a date, or a
 * literal in the field's date_format), else the name of the field it refers to.
 */
function dateReplacement(ctx: RuleContext): Record<string, string> {
  const param = ctx.parameters[0] ?? ''
  const format = ctx.getRule?.(ctx.attribute, 'date_format')?.[0]
  const isDate = relativeDate(param) !== undefined || !Number.isNaN(readDate(param, format))
  return { date: isDate && !Arr.has(ctx.data, param) ? param : displayName(ctx, param) }
}

const comparison = (rule: DateRule): BuiltinRule => ({
  validate: (ctx) => compareDates(ctx, rule),
  messageKey: () => rule,
  replacements: dateReplacement,
})

export const dateRules: Record<string, BuiltinRule> = {
  date: {
    validate: (ctx) => typeof ctx.value === 'string' && !Number.isNaN(parseDate(ctx.value)),
    messageKey: () => 'date',
  },
  before: comparison('before'),
  before_or_equal: comparison('before_or_equal'),
  after: comparison('after'),
  after_or_equal: comparison('after_or_equal'),
  date_equals: comparison('date_equals'),
  /**
   * Laravel's validateDateFormat(): the value (text, or a number) reads with one of the formats (PHP's characters,
   * `date_format:Y-m-d,d/m/Y`) and formats back to the same text, so `2026-02-30` and `2026-2-28` fail `Y-m-d`.
   */
  date_format: {
    validate: (ctx) => {
      for (const format of ctx.parameters) assertSupportedFormat('date_format', format)
      if (typeof ctx.value !== 'string' && !(typeof ctx.value === 'number' && Number.isFinite(ctx.value))) return false
      const text = String(ctx.value)
      return ctx.parameters.some((format) => matchesFormat(format, text))
    },
    messageKey: () => 'date_format',
    replacements: (ctx) => ({ format: ctx.parameters[0] ?? '' }),
  },
}
