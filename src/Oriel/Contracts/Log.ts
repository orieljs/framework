import { token } from './Container'

export type LogLevel = 'emergency' | 'alert' | 'critical' | 'error' | 'warning' | 'notice' | 'info' | 'debug'

export interface Logger {
  log(level: LogLevel, message: string, context?: Record<string, unknown>): void
  emergency(message: string, context?: Record<string, unknown>): void
  alert(message: string, context?: Record<string, unknown>): void
  critical(message: string, context?: Record<string, unknown>): void
  error(message: string, context?: Record<string, unknown>): void
  warning(message: string, context?: Record<string, unknown>): void
  notice(message: string, context?: Record<string, unknown>): void
  info(message: string, context?: Record<string, unknown>): void
  debug(message: string, context?: Record<string, unknown>): void
  /** Adds context to every later log entry in the current scope (request or job). */
  withContext(context: Record<string, unknown>): this
}

export interface LogManager extends Logger {
  channel(name?: string): Logger
  stack(channels: string[]): Logger
  /** Writes out and closes the channels opened so far (log files are written asynchronously); a script awaits it last. */
  flush(): Promise<void>
}
export const LogManager = token<LogManager>('Log.Manager')
