import pino from 'pino'
import type { LogLevel } from '@orieljs/contracts'
import { BaseLogger } from './BaseLogger'

/** Maps an RFC 5424 level onto pino's own (narrower) level methods. The real level is kept in the payload. */
const PINO_METHOD: Record<LogLevel, 'fatal' | 'error' | 'warn' | 'info' | 'debug'> = {
  emergency: 'fatal',
  alert: 'fatal',
  critical: 'fatal',
  error: 'error',
  warning: 'warn',
  notice: 'info',
  info: 'info',
  debug: 'debug',
}

/** A channel backed by a pino logger writing to an arbitrary destination stream (file, stderr, ...). */
export class PinoLogger extends BaseLogger {
  private flushing: Promise<void> | undefined

  constructor(
    private readonly pinoInstance: pino.Logger,
    minimumLevel: LogLevel = 'debug',
    /** Writes out and closes the destination; the channel factories pass one for each destination they open. */
    private readonly closeDestination: () => Promise<void> = async () => {},
  ) {
    super(minimumLevel)
  }

  /**
   * Writes out every entry still buffered and closes the destination. pino writes asynchronously, so a process
   * awaits this before it exits (runConsoleAndExit does). The channel takes no entries afterwards: they're dropped.
   * Not in Laravel, whose handlers write synchronously.
   */
  flush(): Promise<void> {
    return (this.flushing ??= this.closeDestination())
  }

  protected write(level: LogLevel, message: string, context: Record<string, unknown>): void {
    if (this.flushing) return
    this.pinoInstance[PINO_METHOD[level]]({ ...context, rfc5424Level: level }, message)
  }
}
