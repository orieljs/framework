import type { DriverName } from '@orieljs/contracts'
import { LogicError } from '../errors'

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** Laravel's storage format ('Y-m-d H:i:s'), in UTC. */
export function formatDateTime(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  )
}

export function formatDate(date: Date): string {
  return formatDateTime(date).slice(0, 10)
}

/**
 * Parses a stored date/time as UTC. Accepts Dates, epoch milliseconds, 'Y-m-d', 'Y-m-d H:i:s' and ISO strings
 * (the last two with or without a zone suffix; a missing zone means UTC).
 */
export function parseDateTime(value: unknown): Date {
  if (value instanceof Date) return new Date(value.getTime())
  if (typeof value === 'number') return new Date(value)
  const text = String(value).trim()
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(text)
  if (match) {
    const [, day, time = '00:00:00', zone] = match
    let offset = 'Z'
    if (zone && zone.toUpperCase() !== 'Z') offset = zone.length === 3 ? `${zone}:00` : zone.includes(':') ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`
    return new Date(`${day}T${time.length === 5 ? `${time}:00` : time}${offset}`)
  }
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) throw new LogicError(`Unable to parse [${text}] as a date.`)
  return parsed
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

/** Normalizes one binding for the driver: booleans, dates, JSON and undefined. */
export function prepareValue(value: unknown, driver: DriverName): unknown {
  if (value === undefined) return null
  if (typeof value === 'boolean') return driver === 'pgsql' ? value : value ? 1 : 0
  if (value instanceof Date) return formatDateTime(value)
  if (Array.isArray(value) || isPlainObject(value)) return JSON.stringify(value)
  return value
}
