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
  /** `answers` answers the command's questions, in order; a question beyond them fails. */
  call(command: string, parameters?: Record<string, unknown>, options?: { answers?: string[] }): Promise<number>
  /** Output buffered from the last call(). */
  output(): string
  all(): Record<string, Command>
  /** Register command classes or instances (components call this from their provider's boot()). */
  register(...commands: Array<Command | (new () => Command)>): void
  /** Closure command, like Artisan::command() in routes/console.ts. `this` is the command (argument(), info(), …). */
  command(signature: string, handler: (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>): ClosureCommand
  /**
   * Loads the app's commands (app/Console/Commands) and routes/console.ts, once (Laravel's Kernel::bootstrap()). The
   * console does it at start; a web request that needs the schedule (Vercel Cron) asks for it.
   */
  bootstrap(): Promise<void>
}
export const ConsoleKernel = token<ConsoleKernel>('Console.Kernel')

/** A callback a scheduled event runs before or after itself (before(), after(), onSuccess(), onFailure()). */
export type ScheduleHook = () => unknown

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
  /**
   * Runs every N seconds: the event is due every minute, and schedule:run (or schedule:work) keeps running it until
   * the minute ends. N divides 60.
   */
  everySecond(): this
  everyTwoSeconds(): this
  everyFiveSeconds(): this
  everyTenSeconds(): this
  everyFifteenSeconds(): this
  everyTwentySeconds(): this
  everyThirtySeconds(): this
  everyMinute(): this
  everyTwoMinutes(): this
  everyThreeMinutes(): this
  everyFourMinutes(): this
  everyFiveMinutes(): this
  everyTenMinutes(): this
  everyFifteenMinutes(): this
  everyThirtyMinutes(): this
  hourly(): this
  /** At these minutes past every hour. */
  hourlyAt(minute: number | readonly number[]): this
  /** Every odd hour (1, 3, … 23), at `minute` past (0 by default). */
  everyOddHour(minute?: number | readonly number[]): this
  everyTwoHours(minute?: number | readonly number[]): this
  everyThreeHours(minute?: number | readonly number[]): this
  everyFourHours(minute?: number | readonly number[]): this
  everySixHours(minute?: number | readonly number[]): this
  daily(): this
  /** The same as dailyAt(). */
  at(time: string): this
  dailyAt(time: string): this
  twiceDaily(first?: number, second?: number): this
  /** At hours `first` and `second`, `minute` past. */
  twiceDailyAt(first?: number, second?: number, minute?: number): this
  weekdays(): this
  weekends(): this
  mondays(): this
  tuesdays(): this
  wednesdays(): this
  thursdays(): this
  fridays(): this
  saturdays(): this
  sundays(): this
  weekly(): this
  /** On these days of the week (0 = Sunday … 6 = Saturday), at `time` ('0:0' by default). */
  weeklyOn(day: number | readonly number[], time?: string): this
  monthly(): this
  monthlyOn(day?: number, time?: string): this
  twiceMonthly(first?: number, second?: number, time?: string): this
  /** On the last day of every month, at `time`. */
  lastDayOfMonth(time?: string): this
  quarterly(): this
  /** On day `day` of the first month of each quarter, at `time`. */
  quarterlyOn(day?: number, time?: string): this
  yearly(): this
  yearlyOn(month?: number, day?: number, time?: string): this
  /** On these days of the week (0 = Sunday … 6 = Saturday): `days([1, 3])` or `days(1, 3)`. */
  days(days: number | readonly number[], ...more: number[]): this
  timezone(timezone: string): this
  between(start: string, end: string): this
  /** Skips the event between these times (a window may cross midnight: '23:00', '4:00'). */
  unlessBetween(start: string, end: string): this
  when(callback: () => boolean | Promise<boolean>): this
  skip(callback: () => boolean | Promise<boolean>): this
  /** Uses a cache lock (default 1440 minutes). */
  withoutOverlapping(expiresAtMinutes?: number): this
  /** Uses a cache lock so only one server runs it. */
  onOneServer(): this
  runInBackground(): this
  /** Runs even while the app is down for maintenance (Laravel's evenInMaintenanceMode()). */
  evenInMaintenanceMode(): this
  runsInMaintenanceMode(): boolean
  name(name: string): this
  description(description: string): this
  /** Runs before the event, once its filters and locks let it run. */
  before(callback: ScheduleHook): this
  /** Runs after the event, whether it succeeded or failed (also then()). */
  after(callback: ScheduleHook): this
  then(callback: ScheduleHook): this
  /** Runs after the event when it succeeded: a command exited 0, a closure neither threw nor returned false. */
  onSuccess(callback: ScheduleHook): this
  /** Runs after the event when it failed: a command exited non-zero, a closure threw or returned false. */
  onFailure(callback: ScheduleHook): this
  /** The name, else the description: the command, the job's class, or 'Closure'. schedule:list shows it. */
  getSummaryForDisplay(): string
  /**
   * The cache lock withoutOverlapping() holds: `framework/schedule-` and the sha1 of the expression and the command,
   * or of the name for call() and job() events (Laravel's mutexName()). schedule:clear-cache deletes it.
   */
  mutexName(): string
  /** Due at `now`; never while `downForMaintenance`, unless evenInMaintenanceMode(). */
  isDue(now: Date, downForMaintenance?: boolean): boolean
  run(): Promise<void>
}

export interface Schedule {
  command(command: string, parameters?: string[]): ScheduledEvent
  job(job: Job, queue?: string, connection?: string): ScheduledEvent
  call(callback: () => unknown | Promise<unknown>): ScheduledEvent
  events(): ScheduledEvent[]
  /** The events due at `now`; while `downForMaintenance`, only the evenInMaintenanceMode() ones. */
  dueEvents(now: Date, downForMaintenance?: boolean): ScheduledEvent[]
  /** The events with a due minute after `from` and up to `to`, each once: what a trigger that runs now and then owes. */
  dueBetween(from: Date, to: Date): ScheduledEvent[]
}
export const Schedule = token<Schedule>('Console.Schedule')
