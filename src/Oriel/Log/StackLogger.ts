import type { Logger, LogLevel } from '@orieljs/contracts'
import { mergeLogContext } from './context'

/** `Log.stack([...])`: fans every entry out to each constituent channel, which does its own level filtering. */
export class StackLogger implements Logger {
  constructor(private readonly channels: Logger[]) {}

  log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    for (const channel of this.channels) channel.log(level, message, context)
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

  /** Context is scoped by the container (see context.ts), not per-instance, so this affects every channel. */
  withContext(context: Record<string, unknown>): this {
    mergeLogContext(context)
    return this
  }
}
