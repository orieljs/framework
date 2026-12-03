import { isDeepStrictEqual } from 'node:util'
import type { Row } from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import { InvalidCastError, LogicError } from '../errors'
import { formatDate, formatDateTime, parseDateTime } from '../Query/values'

/**
 * A custom cast (Laravel's CastsAttributes): get() turns the stored value into what the model exposes, set() turns
 * an assigned value back into what is stored.
 */
export interface CastsAttributes<TGet = unknown, TSet = TGet> {
  get(model: object, key: string, value: unknown, attributes: Row): TGet
  set(model: object, key: string, value: TSet, attributes: Row): unknown
}

/** A TypeScript enum object (string or numeric) used as a cast: casts = { status: PostStatus }. */
export type EnumLike = Record<string, string | number>

export type BuiltInCast =
  | 'int' | 'integer' | 'float' | 'double' | 'real' | 'string' | 'bool' | 'boolean'
  | 'array' | 'json' | 'object' | 'collection'
  | 'date' | 'datetime' | 'immutable_date' | 'immutable_datetime' | 'timestamp'
  | 'hashed'
  | `decimal:${number}`

export type CastDefinition = BuiltInCast | EnumLike | CastsAttributes | (new () => CastsAttributes)

const JSON_CASTS = new Set(['array', 'json', 'object', 'collection'])
const DATE_CASTS = new Set(['date', 'datetime', 'immutable_date', 'immutable_datetime'])
const PRIMITIVE_CASTS = new Set(['int', 'integer', 'float', 'double', 'real', 'string', 'bool', 'boolean', 'timestamp'])
/** Laravel's hashed cast: the model hashes the assigned value when it is saved (Model.save()). */
const HASHED_CAST = 'hashed'

const isCustom = (cast: CastDefinition): cast is CastsAttributes =>
  typeof cast === 'object' && typeof (cast as Partial<CastsAttributes>).get === 'function' && typeof (cast as Partial<CastsAttributes>).set === 'function'

const isCustomClass = (cast: CastDefinition): cast is new () => CastsAttributes => typeof cast === 'function'

const isEnum = (cast: CastDefinition): cast is EnumLike => typeof cast === 'object' && !isCustom(cast)

/** Builds the custom cast instance for a class-valued cast (cached per class). */
const instances = new WeakMap<new () => CastsAttributes, CastsAttributes>()
function customCaster(cast: CastsAttributes | (new () => CastsAttributes)): CastsAttributes {
  if (!isCustomClass(cast)) return cast
  let instance = instances.get(cast)
  if (!instance) instances.set(cast, (instance = new cast()))
  return instance
}

/** The values of a TypeScript enum. Numeric enums also map values back to names; those reverse entries are skipped. */
export function enumValues(cast: EnumLike): Array<string | number> {
  return Object.entries(cast)
    .filter(([key]) => !/^\d+$/.test(key))
    .map(([, value]) => value)
}

export const isJsonCast = (cast: CastDefinition | undefined): boolean => typeof cast === 'string' && JSON_CASTS.has(cast)
export const isDateCast = (cast: CastDefinition | undefined): boolean => typeof cast === 'string' && DATE_CASTS.has(cast)
export const isHashedCast = (cast: CastDefinition | undefined): boolean => cast === HASHED_CAST
/** A cast whose value is a class instance, so dirty checks and serialization go through custom logic. */
export const isCustomCast = (cast: CastDefinition | undefined): boolean => cast !== undefined && (isCustom(cast) || isCustomClass(cast))

const decimalPlaces = (cast: string): number | undefined => (cast.startsWith('decimal:') ? Number(cast.slice(8)) : undefined)

const isBuiltInCast = (cast: string): boolean =>
  JSON_CASTS.has(cast) || DATE_CASTS.has(cast) || PRIMITIVE_CASTS.has(cast) || cast === HASHED_CAST || /^decimal:\d+$/.test(cast)

/** Throws InvalidCastError for a cast string that isn't one of the built-in casts. */
function assertBuiltInCast(cast: string, key: string, className: string): void {
  if (!isBuiltInCast(cast)) throw new InvalidCastError(className, key, cast)
}

const toBoolean = (value: unknown): boolean => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number' || typeof value === 'bigint') return Number(value) !== 0
  const text = String(value).toLowerCase()
  return !(text === '' || text === '0' || text === 'f' || text === 'false')
}

/** Laravel's castAttribute(): the stored value → the value the model exposes. null stays null (except custom casts). */
export function castGet(model: object, key: string, cast: CastDefinition, value: unknown, attributes: Row, className: string): unknown {
  if (isCustom(cast) || isCustomClass(cast)) return customCaster(cast).get(model, key, value, attributes)
  if (typeof cast === 'string') assertBuiltInCast(cast, key, className)
  if (value === null || value === undefined) return value
  if (isEnum(cast)) {
    const allowed = enumValues(cast)
    const match = allowed.find((candidate) => candidate === value || String(candidate) === String(value))
    if (match === undefined) throw new LogicError(`"${String(value)}" is not a valid backing value for the cast of [${key}] on [${className}].`)
    return match
  }
  const places = decimalPlaces(cast)
  if (places !== undefined) return Number(value).toFixed(places)
  switch (cast) {
    case 'int': case 'integer':
      return Math.trunc(Number(value))
    case 'float': case 'double': case 'real':
      return Number(value)
    case 'string':
      return String(value)
    case 'bool': case 'boolean':
      return toBoolean(value)
    case 'array': case 'json': case 'object':
      // Postgres and MySQL drivers hand back json columns already parsed; copy them so the original stays intact.
      return typeof value === 'string' ? JSON.parse(value) : structuredClone(value)
    case 'collection':
      return new Collection((typeof value === 'string' ? JSON.parse(value) : structuredClone(value)) as unknown[])
    case 'date': case 'immutable_date': {
      const date = parseDateTime(value)
      date.setUTCHours(0, 0, 0, 0)
      return date
    }
    case 'datetime': case 'immutable_datetime':
      return parseDateTime(value)
    case 'timestamp':
      return Math.floor(parseDateTime(value).getTime() / 1000)
  }
  return value
}

/** The value assigned to a cast attribute → the value stored in the model's attributes (and later bound). */
export function castSet(model: object, key: string, cast: CastDefinition, value: unknown, attributes: Row, className: string): unknown {
  if (isCustom(cast) || isCustomClass(cast)) return customCaster(cast).set(model, key, value, attributes)
  if (typeof cast === 'string') assertBuiltInCast(cast, key, className)
  if (value === null || value === undefined) return null
  if (isEnum(cast)) return castGet(model, key, cast, value, attributes, className)
  if (typeof cast !== 'string') return value
  if (JSON_CASTS.has(cast)) return JSON.stringify(value instanceof Collection ? value.all() : value)
  if (cast === 'date' || cast === 'immutable_date') return formatDate(assignedDate(value))
  if (cast === 'datetime' || cast === 'immutable_datetime' || cast === 'timestamp') return formatDateTime(assignedDate(value))
  return value
}

/** A value assigned to a date cast: a number is a Unix time in seconds, as Laravel's asDateTime() reads it. */
const assignedDate = (value: unknown): Date => (typeof value === 'number' ? new Date(value * 1000) : parseDateTime(value))

/**
 * Laravel's originalIsEquivalent(): does the stored value still mean the same thing as the original?
 * Keeps save() from writing columns whose value only changed representation (1 vs true, '5' vs 5, same instant).
 */
export function isEquivalent(cast: CastDefinition | undefined, current: unknown, original: unknown, model: object, key: string, className: string): boolean {
  if (current === original) return true
  if (current === null || current === undefined || original === null || original === undefined) return false
  if (cast !== undefined) {
    if (isDateCast(cast) || cast === 'timestamp') {
      return parseDateTime(current).getTime() === parseDateTime(original).getTime()
    }
    if (typeof cast === 'string' && ['float', 'double', 'real'].includes(cast)) {
      return Math.abs(Number(current) - Number(original)) < Number.EPSILON * 4
    }
    const read = (value: unknown) => castGet(model, key, cast, value, {}, className)
    if (typeof cast === 'string' && (JSON_CASTS.has(cast) || PRIMITIVE_CASTS.has(cast) || cast.startsWith('decimal:'))) {
      const a = read(current)
      const b = read(original)
      return isDeepStrictEqual(a instanceof Collection ? a.all() : a, b instanceof Collection ? b.all() : b)
    }
    if (isEnum(cast)) return String(current) === String(original)
  }
  const numeric = (value: unknown) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))))
  return numeric(current) && numeric(original) && Number(current) === Number(original)
}
