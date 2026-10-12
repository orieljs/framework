import type { Container, Logger, LogLevel } from '@orieljs/contracts'
import { ConfigRepository, LogManager as LogManagerToken } from '@orieljs/contracts'
import { createDailyChannel, createSingleChannel, createStderrChannel } from './channels'
import { mergeLogContext } from './context'
import { LogChannelCycleError, UnknownLogChannelError, UnknownLogDriverError } from './errors'
import { NullLogger } from './NullLogger'
import { StackLogger } from './StackLogger'

type ChannelConfig = Record<string, unknown>
type Driver = (config: ChannelConfig) => Logger

/** A channel holding buffered entries (PinoLogger); the null and stack channels have nothing of their own. */
interface Flushable {
  flush(): Promise<void>
}
const isFlushable = (channel: Logger): channel is Logger & Flushable => typeof (channel as Partial<Flushable>).flush === 'function'

interface LoggingConfig {
  default: string
  channels: Record<string, ChannelConfig>
}

const level = (config: ChannelConfig): LogLevel => (config.level as LogLevel | undefined) ?? 'debug'

/** `LogManager`: resolves channels by name from `config('logging')`, lazily and cached. */
export class LogManager implements LogManagerToken {
  private readonly channels = new Map<string, Logger>()
  private readonly drivers = new Map<string, Driver>()
  private readonly resolving = new Set<string>()

  constructor(private readonly container: Container) {
    this.drivers.set('single', (config) => createSingleChannel(String(config.path ?? ''), level(config)))
    this.drivers.set('daily', (config) => createDailyChannel(String(config.path ?? ''), Number(config.days ?? 14), level(config)))
    this.drivers.set('stderr', (config) => createStderrChannel(level(config)))
    this.drivers.set('null', () => new NullLogger())
    this.drivers.set('stack', (config) => this.stack((config.channels as string[] | undefined) ?? []))
  }

  private loggingConfig(): LoggingConfig {
    return this.container.make(ConfigRepository).get<LoggingConfig>('logging', { default: 'stack', channels: {} })
  }

  channel(name?: string): Logger {
    const loggingConfig = this.loggingConfig()
    const channelName = name ?? loggingConfig.default
    let channel = this.channels.get(channelName)
    if (!channel) {
      if (this.resolving.has(channelName)) throw new LogChannelCycleError(channelName)
      const channelConfig = loggingConfig.channels[channelName]
      if (!channelConfig) throw new UnknownLogChannelError(channelName)
      const driverName = channelConfig.driver as string | undefined
      const driver = driverName ? this.drivers.get(driverName) : undefined
      if (!driver) throw new UnknownLogDriverError(String(driverName))
      this.resolving.add(channelName)
      try {
        channel = driver(channelConfig)
      } finally {
        this.resolving.delete(channelName)
      }
      this.channels.set(channelName, channel)
    }
    return channel
  }

  stack(channels: string[]): Logger {
    return new StackLogger(channels.map((name) => this.channel(name)))
  }

  /**
   * Writes out and closes every channel resolved so far, then forgets them, so the next entry opens its file again.
   * pino writes asynchronously, so a console process awaits this before it exits (runConsoleAndExit does). Not in
   * Laravel, whose handlers write synchronously.
   */
  async flush(): Promise<void> {
    const channels = [...this.channels.values()]
    this.channels.clear()
    await Promise.all(channels.filter(isFlushable).map((channel) => channel.flush()))
  }

  log(logLevel: LogLevel, message: string, context?: Record<string, unknown>): void {
    this.channel().log(logLevel, message, context)
  }
  emergency(message: string, context?: Record<string, unknown>): void {
    this.channel().emergency(message, context)
  }
  alert(message: string, context?: Record<string, unknown>): void {
    this.channel().alert(message, context)
  }
  critical(message: string, context?: Record<string, unknown>): void {
    this.channel().critical(message, context)
  }
  error(message: string, context?: Record<string, unknown>): void {
    this.channel().error(message, context)
  }
  warning(message: string, context?: Record<string, unknown>): void {
    this.channel().warning(message, context)
  }
  notice(message: string, context?: Record<string, unknown>): void {
    this.channel().notice(message, context)
  }
  info(message: string, context?: Record<string, unknown>): void {
    this.channel().info(message, context)
  }
  debug(message: string, context?: Record<string, unknown>): void {
    this.channel().debug(message, context)
  }

  withContext(context: Record<string, unknown>): this {
    mergeLogContext(context)
    return this
  }
}
