import { token } from './Container'
import type { Job } from './Queue'

/** A CLI command. Signature uses Laravel syntax: 'mail:send {user} {--queue=default}'. */
export interface Command {
  readonly signature: string
  readonly description: string
  handle(): number | void | Promise<number | void>
}

export interface ConsoleKernel {
  /** Returns the exit code. */
  handle(argv: string[]): Promise<number>
  call(command: string, parameters?: Record<string, unknown>): Promise<number>
  /** Output buffered from the last call(). */
  output(): string
  all(): Record<string, Command>
}
export const ConsoleKernel = token<ConsoleKernel>('Console.Kernel')

export interface ScheduledEvent {
  readonly expression: string
  cron(expression: string): this
  everyMinute(): this
  everyFiveMinutes(): this
  everyFifteenMinutes(): this
  everyThirtyMinutes(): this
  hourly(): this
  hourlyAt(minute: number): this
  daily(): this
  dailyAt(time: string): this
  twiceDaily(first?: number, second?: number): this
  weekly(): this
  weeklyOn(day: number, time?: string): this
  monthly(): this
  monthlyOn(day: number, time?: string): this
  yearly(): this
  weekdays(): this
  weekends(): this
  timezone(timezone: string): this
  between(start: string, end: string): this
  when(callback: () => boolean | Promise<boolean>): this
  skip(callback: () => boolean | Promise<boolean>): this
  /** Uses a cache lock (default 1440 minutes). */
  withoutOverlapping(expiresAtMinutes?: number): this
  /** Uses a cache lock so only one server runs it. */
  onOneServer(): this
  runInBackground(): this
  name(name: string): this
  description(description: string): this
  isDue(now: Date): boolean
  run(): Promise<void>
}

export interface Schedule {
  command(command: string, parameters?: string[]): ScheduledEvent
  job(job: Job, queue?: string, connection?: string): ScheduledEvent
  call(callback: () => unknown | Promise<unknown>): ScheduledEvent
  events(): ScheduledEvent[]
  dueEvents(now: Date): ScheduledEvent[]
}
export const Schedule = token<Schedule>('Console.Schedule')
