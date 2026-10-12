import { token } from './Container'
import type { Job } from './Queue'

/** A CLI command. Signature uses Laravel syntax: 'mail:send {user} {--queue=default}'. */
export interface Command {
  readonly signature: string
  readonly description: string
  handle(): number | void | Promise<number | void>
}

export type OptionValue = string | boolean | string[] | undefined

/** `this` inside a closure command (Laravel's Command API). */
export interface CommandContext extends Command {
  argument(name: string): string | string[] | undefined
  arguments(): Record<string, string | string[]>
  option(name: string): OptionValue
  options(): Record<string, OptionValue>
  info(message: string): void
  line(message?: string): void
  comment(message: string): void
  warn(message: string): void
  error(message: string): void
  newLine(count?: number): void
  table(headers: string[], rows: string[][]): void
  ask(question: string, defaultValue?: string): Promise<string>
  secret(question: string): Promise<string>
  confirm(question: string, defaultValue?: boolean): Promise<boolean>
  choice(question: string, choices: string[], defaultIndex?: number): Promise<string>
}

/** What ConsoleKernel.command() returns. */
export interface ClosureCommand extends CommandContext {
  purpose(description: string): this
}

export interface ConsoleKernel {
  /** Returns the exit code. */
  handle(argv: string[]): Promise<number>
  call(command: string, parameters?: Record<string, unknown>): Promise<number>
  /** Output buffered from the last call(). */
  output(): string
  all(): Record<string, Command>
  /** Register command classes or instances (components call this from their provider's boot()). */
  register(...commands: Array<Command | (new () => Command)>): void
  /** Closure command, like Artisan::command() in routes/console.ts. `this` is the command (argument(), info(), …). */
  command(signature: string, handler: (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>): ClosureCommand
}
export const ConsoleKernel = token<ConsoleKernel>('Console.Kernel')

export interface ScheduledEvent {
  readonly expression: string
  /**
   * What a Schedule.command() event runs: the command and its parameters ('posts:announce --force'), without the
   * runtime and `oriel` in front. Undefined for call() and job() events. Laravel's `$event->command`.
   */
  readonly command: string | undefined
  /** Whether withoutOverlapping() was called. Laravel's `$event->withoutOverlapping`, a method's name here. */
  readonly preventsOverlapping: boolean
  /** Minutes the withoutOverlapping() lock is kept at most (1440 unless withoutOverlapping() says). Laravel's `$event->expiresAt`. */
  readonly expiresAt: number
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
  /** The name, else the description: the command, the job's class, or 'Closure'. schedule:list shows it. */
  getSummaryForDisplay(): string
  /**
   * The cache lock withoutOverlapping() holds: `framework/schedule-` and the sha1 of the expression and the command,
   * or of the name for call() and job() events (Laravel's mutexName()). schedule:clear-cache deletes it.
   */
  mutexName(): string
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
