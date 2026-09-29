import type { LogLevel } from '@orieljs/contracts'
import { InvalidLogLevelError } from './errors'

/** RFC 5424 severities, most severe first. Higher numbers are more severe. */
export const LEVEL_SEVERITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  notice: 30,
  warning: 40,
  error: 50,
  critical: 60,
  alert: 70,
  emergency: 80,
}

/** Throws `InvalidLogLevelError` unless `level` is one of the eight RFC 5424 names (no aliases like `warn`). */
export function assertLogLevel(level: unknown): asserts level is LogLevel {
  if (typeof level !== 'string' || !Object.hasOwn(LEVEL_SEVERITY, level)) throw new InvalidLogLevelError(String(level))
}

/** True when `level` is at least as severe as `minimum` (e.g. `error` meets a `warning` threshold). */
export function meetsLevel(level: LogLevel, minimum: LogLevel): boolean {
  return LEVEL_SEVERITY[level] >= LEVEL_SEVERITY[minimum]
}

/**
 * `Error` objects don't survive `JSON.stringify` (message/stack/name aren't own enumerable properties), so any
 * `Error` values directly on the context object are expanded one level deep into a plain `{ name, message, stack }`.
 * This is how `LogManager.error(message, { exception })` (Http's exception handler) ends up readable in log output.
 */
export function serializeContext(context: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!context) return {}
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(context)) {
    result[key] = value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value
  }
  return result
}
