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
  constructor(
    private readonly pinoInstance: pino.Logger,
    minimumLevel: LogLevel = 'debug',
  ) {
    super(minimumLevel)
  }

  protected write(level: LogLevel, message: string, context: Record<string, unknown>): void {
    this.pinoInstance[PINO_METHOD[level]]({ ...context, rfc5424Level: level }, message)
  }
}
