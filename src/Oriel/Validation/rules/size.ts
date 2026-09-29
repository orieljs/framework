import type { BuiltinRule, RuleContext } from '../parse'
import { isUploadedFileLike } from '../parse'
import { isNumeric } from './type'

type SizeType = 'numeric' | 'array' | 'file' | 'string'

function hasAny(ctx: RuleContext, names: string[]): boolean {
  return names.some((name) => ctx.ruleNames.includes(name))
}

/** A JSON object is a PHP associative array, so it's counted like one. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * What a size rule measures and which message family it reports, decided in one place so the check and the
 * message always agree (Laravel's getSize + getAttributeType):
 * - numeric/integer rule: the number itself (a non-numeric value falls back to its string length, which the
 *   numeric rule rejects anyway);
 * - an array (or plain object): its item count;
 * - an uploaded file: its size in fractional kilobytes;
 * - a file/image rule on something that isn't a file: NaN, so every size comparison fails;
 * - anything else: the length of its string form (a number without a numeric rule counts its digits).
 */
function measure(ctx: RuleContext): { type: SizeType; size: number } {
  const { value } = ctx
  if (hasAny(ctx, ['numeric', 'integer'])) {
    return { type: 'numeric', size: isNumeric(value) ? Number(value) : stringLength(value) }
  }
  if (Array.isArray(value)) return { type: 'array', size: value.length }
  if (isUploadedFileLike(value)) return { type: 'file', size: value.size / 1024 }
  if (hasAny(ctx, ['file', 'image'])) return { type: 'file', size: Number.NaN }
  if (isPlainObject(value)) return { type: 'array', size: Object.keys(value).length }
  if (hasAny(ctx, ['array'])) return { type: 'array', size: stringLength(value) }
  return { type: 'string', size: stringLength(value) }
}

function stringLength(value: unknown): number {
  if (value === null || value === undefined) return 0
  return [...String(value)].length
}

function sizeOf(ctx: RuleContext): number {
  return measure(ctx).size
}

function sizeType(ctx: RuleContext): SizeType {
  return measure(ctx).type
}

export const sizeRules: Record<string, BuiltinRule> = {
  max: {
    validate: (ctx) => sizeOf(ctx) <= Number(ctx.parameters[0]),
    messageKey: (ctx) => `max.${sizeType(ctx)}`,
    replacements: (ctx) => ({ max: ctx.parameters[0] ?? '' }),
  },
  min: {
    validate: (ctx) => sizeOf(ctx) >= Number(ctx.parameters[0]),
    messageKey: (ctx) => `min.${sizeType(ctx)}`,
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '' }),
  },
  between: {
    validate: (ctx) => {
      const size = sizeOf(ctx)
      return size >= Number(ctx.parameters[0]) && size <= Number(ctx.parameters[1])
    },
    messageKey: (ctx) => `between.${sizeType(ctx)}`,
    replacements: (ctx) => ({ min: ctx.parameters[0] ?? '', max: ctx.parameters[1] ?? '' }),
  },
  size: {
    validate: (ctx) => sizeOf(ctx) === Number(ctx.parameters[0]),
    messageKey: (ctx) => `size.${sizeType(ctx)}`,
    replacements: (ctx) => ({ size: ctx.parameters[0] ?? '' }),
  },
  in: { validate: (ctx) => ctx.parameters.includes(String(ctx.value)), messageKey: () => 'in' },
  not_in: { validate: (ctx) => !ctx.parameters.includes(String(ctx.value)), messageKey: () => 'not_in' },
}
