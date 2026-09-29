import type { Logger, LogLevel } from '@orieljs/contracts'
import { currentLogContext, mergeLogContext } from './context'
import { assertLogLevel, meetsLevel, serializeContext } from './levels'

/**
 * Implements the full `Logger` contract on top of one `write()` method: level filtering, merging in the current
 * scope's context (`context.ts`) and serializing `Error` values (`levels.ts`) all happen here, once.
 */
export abstract class BaseLogger implements Logger {
  constructor(protected readonly minimumLevel: LogLevel = 'debug') {
    assertLogLevel(minimumLevel)
  }

  log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    if (!meetsLevel(level, this.minimumLevel)) return
    this.write(level, message, serializeContext({ ...currentLogContext(), ...context }))
  }

  emergency(message: string, context?: Record<string, unknown>): void {
    this.log('emergency', message, context)
  }
  alert(message: string, context?: Record<string, unknown>): void {
    this.log('alert', message, context)
  }
  critical(message: string, context?: Record<string, unknown>): void {
    this.log('critical', message, context)
  }
  error(message: string, context?: Record<string, unknown>): void {
    this.log('error', message, context)
  }
  warning(message: string, context?: Record<string, unknown>): void {
    this.log('warning', message, context)
  }
  notice(message: string, context?: Record<string, unknown>): void {
    this.log('notice', message, context)
  }
  info(message: string, context?: Record<string, unknown>): void {
    this.log('info', message, context)
  }
  debug(message: string, context?: Record<string, unknown>): void {
    this.log('debug', message, context)
  }

  withContext(context: Record<string, unknown>): this {
    mergeLogContext(context)
    return this
  }

  /** Called only when `level` already meets this logger's configured minimum, with context fully resolved. */
  protected abstract write(level: LogLevel, message: string, context: Record<string, unknown>): void
}
