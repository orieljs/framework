import type { LogManager } from '@orieljs/contracts'
import { LogManager as LogManagerToken } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'

/** The `Log` facade (Laravel's `Illuminate\Support\Facades\Log`). `Log.channel('single').info(...)`. */
export const Log = facade<LogManager>(LogManagerToken)

/** With no args, the LogManager itself. With a message, logs it at `debug` (Laravel's `logger()` helper). */
export function logger(): LogManager
export function logger(message: string, context?: Record<string, unknown>): void
export function logger(message?: string, context?: Record<string, unknown>): LogManager | void {
  const manager = inject(LogManagerToken)
  if (message === undefined) return manager
  manager.debug(message, context)
}
