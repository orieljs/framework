import { LogManager as LogManagerToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { LogManager } from './LogManager'

/** Binds the LogManager and merges Laravel 11's `logging` defaults (stack -> single, LOG_LEVEL=debug). */
export class LogServiceProvider extends ServiceProvider {
  override register(): void {
    const level = process.env.LOG_LEVEL ?? 'debug'
    this.mergeConfigFrom(
      {
        default: process.env.LOG_CHANNEL ?? 'stack',
        channels: {
          stack: { driver: 'stack', channels: (process.env.LOG_STACK ?? 'single').split(',') },
          single: { driver: 'single', path: this.app.storagePath('logs/oriel.log'), level },
          daily: { driver: 'daily', path: this.app.storagePath('logs/oriel.log'), level, days: 14 },
          stderr: { driver: 'stderr', level },
          null: { driver: 'null' },
        },
      },
      'logging',
    )
    this.app.singleton(LogManagerToken, (container) => new LogManager(container))
  }
}
