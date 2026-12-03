import { createHash } from 'node:crypto'
import type {
  Job,
  Lock,
  Schedule as ScheduleContract,
  ScheduledEvent as ScheduledEventContract,
  ScheduleHook,
} from '@orieljs/contracts'
import { BusDispatcher, CacheManager, ConfigRepository, ConsoleKernel, EventDispatcher } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { CronExpressionParser } from 'cron-parser'
import { ScheduleNameRequiredError } from './errors'
import { ScheduledTaskFailed, ScheduledTaskFinished, ScheduledTaskSkipped, ScheduledTaskStarting } from './events'

/** A command that exited non-zero: it ran to the end, so its ScheduledTaskFinished comes before the Failed. */
class ScheduledExitError extends Error {}

/** Dispatches a scheduler event through the current container's EventDispatcher; nothing without one. */
async function dispatchScheduleEvent(event: object): Promise<void> {
  const container = currentContainer()
  if (container?.bound(EventDispatcher)) await container.make(EventDispatcher).dispatch(event)
}

type Filter = () => boolean | Promise<boolean>

/**
 * Bus's queueability rule, copied because Console can't import Bus: ShouldQueue's `shouldQueue: true`, the
 * SHOULD_QUEUE symbol, any ShouldQueue option with a value, or uniqueId()/retryUntil().
 */
const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')
const QUEUE_OPTIONS = ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout'] as const

function isQueueable(job: Job): boolean {
  const members = job as unknown as Record<PropertyKey, unknown>
  if (members.shouldQueue === true || members[SHOULD_QUEUE] === true) return true
  if (QUEUE_OPTIONS.some((option) => members[option] !== undefined)) return true
  return typeof members.uniqueId === 'function' || typeof members.retryUntil === 'function'
}

/** Replaces one space-separated cron field (0 = minute … 4 = day-of-week) without touching the others. */
function spliceField(expression: string, index: number, value: string): string {
  const fields = expression.split(' ')
  fields[index] = value
  return fields.join(' ')
}

/** Laravel's dailyAt(): '9:30' → minute 30, hour 9 ('9' alone is 9:00). */
function timeFields(time: string): [minute: string, hour: string] {
  const [hour = '0', minute = '0'] = time.split(':')
  return [String(Number.parseInt(minute, 10) || 0), String(Number.parseInt(hour, 10) || 0)]
}

const list = (value: number | readonly number[]): string => (typeof value === 'number' ? String(value) : value.join(','))

/** '9:30' (or '09:30') as minutes since midnight, for between() and unlessBetween(). */
function minutesOf(time: string): number {
  const [hour = '0', minute = '0'] = time.split(':')
  return (Number.parseInt(hour, 10) || 0) * 60 + (Number.parseInt(minute, 10) || 0)
}

function sha1(value: string): string {
  return createHash('sha1').update(value).digest('hex')
}

export class ScheduledEventImpl implements ScheduledEventContract {
  private cronExpression = '* * * * *'
  private tz: string | undefined
  private readonly filters: Filter[] = []
  private readonly rejects: Filter[] = []
  private betweenWindow: { start: string; end: string } | undefined
  private unlessWindow: { start: string; end: string } | undefined
  private repeatEverySeconds: number | undefined
  private readonly beforeCallbacks: ScheduleHook[] = []
  /** Each is told whether the event succeeded (onSuccess() and onFailure() pick one side). */
  private readonly afterCallbacks: Array<(succeeded: boolean) => unknown> = []
  /** When run() last started (Laravel's lastChecked), for the every-N-seconds repetitions. */
  private lastChecked: number | undefined
  /** The minute slot this server won with onOneServer(): its repetitions in that minute keep it. */
  private wonServerSlot: number | undefined
  private overlapExpiryMinutes: number | undefined
  /** The overlap lock a run in progress holds, so schedule:work can release it when it is stopped. */
  private heldOverlapLock: Lock | undefined
  private oneServer = false
  private background = false
  private maintenance = false
  private eventName: string | undefined
  private eventDescription: string | undefined

  /**
   * `commandString` is only set for `Schedule.command()` events (the full argv, joined, e.g. "mail:send --force").
   * Its presence is what tells `mutexName()` and the name-required guard apart: a command event's mutex is
   * `sha1(expression + commandString)` (Laravel's `Event::mutexName()`) and never needs `name()`; a closure event
   * (`call()`/`job()`) has no `commandString`, so its mutex is `sha1(name())`, and `withoutOverlapping()`/
   * `onOneServer()` throw until `name()` has been called (Laravel's `CallbackEvent`).
   */
  constructor(
    private readonly executor: () => unknown | Promise<unknown>,
    private readonly commandString?: string,
  ) {}

  get expression(): string {
    return this.cronExpression
  }

  get command(): string | undefined {
    return this.commandString
  }

  get preventsOverlapping(): boolean {
    return this.overlapExpiryMinutes !== undefined
  }

  get expiresAt(): number {
    return this.overlapExpiryMinutes ?? 1440
  }

  cron(expression: string): this {
    this.cronExpression = expression
    return this
  }
  everyMinute(): this {
    return this.splice(0, '*')
  }
  everyFiveMinutes(): this {
    return this.splice(0, '*/5')
  }
  everyFifteenMinutes(): this {
    return this.splice(0, '*/15')
  }
  everyThirtyMinutes(): this {
    return this.splice(0, '*/30')
  }
  hourly(): this {
    return this.splice(0, '0')
  }
  hourlyAt(minute: number | readonly number[]): this {
    return this.hourBased(minute, '*')
  }
  daily(): this {
    return this.hourBased(0, '0')
  }
  dailyAt(time: string): this {
    return this.atTime(time)
  }
  twiceDaily(first = 1, second = 13): this {
    return this.twiceDailyAt(first, second, 0)
  }
  weekly(): this {
    return this.splice(0, '0').splice(1, '0').splice(4, '0')
  }
  weeklyOn(day: number | readonly number[], time = '0:0'): this {
    return this.atTime(time).days(day)
  }
  monthly(): this {
    return this.splice(0, '0').splice(1, '0').splice(2, '1')
  }
  monthlyOn(day = 1, time = '0:0'): this {
    return this.atTime(time).splice(2, String(day))
  }
  yearly(): this {
    return this.splice(0, '0').splice(1, '0').splice(2, '1').splice(3, '1')
  }
  weekdays(): this {
    return this.splice(4, '1-5')
  }
  weekends(): this {
    return this.days(6, 0)
  }
  everySecond(): this {
    return this.repeatEvery(1)
  }
  everyTwoSeconds(): this {
    return this.repeatEvery(2)
  }
  everyFiveSeconds(): this {
    return this.repeatEvery(5)
  }
  everyTenSeconds(): this {
    return this.repeatEvery(10)
  }
  everyFifteenSeconds(): this {
    return this.repeatEvery(15)
  }
  everyTwentySeconds(): this {
    return this.repeatEvery(20)
  }
  everyThirtySeconds(): this {
    return this.repeatEvery(30)
  }
  everyTwoMinutes(): this {
    return this.splice(0, '*/2')
  }
  everyThreeMinutes(): this {
    return this.splice(0, '*/3')
  }
  everyFourMinutes(): this {
    return this.splice(0, '*/4')
  }
  everyTenMinutes(): this {
    return this.splice(0, '*/10')
  }
  everyOddHour(minute: number | readonly number[] = 0): this {
    return this.hourBased(minute, '1-23/2')
  }
  everyTwoHours(minute: number | readonly number[] = 0): this {
    return this.hourBased(minute, '*/2')
  }
  everyThreeHours(minute: number | readonly number[] = 0): this {
    return this.hourBased(minute, '*/3')
  }
  everyFourHours(minute: number | readonly number[] = 0): this {
    return this.hourBased(minute, '*/4')
  }
  everySixHours(minute: number | readonly number[] = 0): this {
    return this.hourBased(minute, '*/6')
  }
  at(time: string): this {
    return this.dailyAt(time)
  }
  twiceDailyAt(first = 1, second = 13, minute = 0): this {
    return this.hourBased(minute, `${first},${second}`)
  }
  mondays(): this {
    return this.days(1)
  }
  tuesdays(): this {
    return this.days(2)
  }
  wednesdays(): this {
    return this.days(3)
  }
  thursdays(): this {
    return this.days(4)
  }
  fridays(): this {
    return this.days(5)
  }
  saturdays(): this {
    return this.days(6)
  }
  sundays(): this {
    return this.days(0)
  }
  twiceMonthly(first = 1, second = 16, time = '0:0'): this {
    return this.atTime(time).splice(2, `${first},${second}`)
  }
  /** Cron's `L`: the last day of whichever month it is, so a long-running schedule:work stays right. */
  lastDayOfMonth(time = '0:0'): this {
    return this.atTime(time).splice(2, 'L')
  }
  quarterly(): this {
    return this.splice(0, '0').splice(1, '0').splice(2, '1').splice(3, '1-12/3')
  }
  quarterlyOn(day = 1, time = '0:0'): this {
    return this.atTime(time).splice(2, String(day)).splice(3, '1-12/3')
  }
  yearlyOn(month = 1, day = 1, time = '0:0'): this {
    return this.atTime(time).splice(2, String(day)).splice(3, String(month))
  }
  days(days: number | readonly number[], ...more: number[]): this {
    return this.splice(4, [...(typeof days === 'number' ? [days] : days), ...more].join(','))
  }
  timezone(timezone: string): this {
    this.tz = timezone
    return this
  }
  between(start: string, end: string): this {
    this.betweenWindow = { start, end }
    return this
  }
  unlessBetween(start: string, end: string): this {
    this.unlessWindow = { start, end }
    return this
  }
  before(callback: ScheduleHook): this {
    this.beforeCallbacks.push(callback)
    return this
  }
  after(callback: ScheduleHook): this {
    return this.then(callback)
  }
  then(callback: ScheduleHook): this {
    this.afterCallbacks.push(() => callback())
    return this
  }
  onSuccess(callback: ScheduleHook): this {
    this.afterCallbacks.push((succeeded) => (succeeded ? callback() : undefined))
    return this
  }
  onFailure(callback: ScheduleHook): this {
    this.afterCallbacks.push((succeeded) => (succeeded ? undefined : callback()))
    return this
  }
  when(callback: Filter): this {
    this.filters.push(callback)
    return this
  }
  skip(callback: Filter): this {
    this.rejects.push(callback)
    return this
  }
  withoutOverlapping(expiresAtMinutes = 1440): this {
    this.requireLockableName('withoutOverlapping')
    this.overlapExpiryMinutes = expiresAtMinutes
    return this
  }
  onOneServer(): this {
    this.requireLockableName('onOneServer')
    this.oneServer = true
    return this
  }
  runInBackground(): this {
    this.background = true
    return this
  }
  evenInMaintenanceMode(): this {
    this.maintenance = true
    return this
  }
  runsInMaintenanceMode(): boolean {
    return this.maintenance
  }
  name(name: string): this {
    this.eventName = name
    return this
  }
  description(description: string): this {
    this.eventDescription = description
    return this
  }

  getSummaryForDisplay(): string {
    return this.eventName ?? this.eventDescription ?? this.commandString ?? 'Closure'
  }

  /** Accessors beyond the contract, read back by the schedule:run/schedule:work loop. */
  getName(): string | undefined {
    return this.eventName
  }
  getDescription(): string | undefined {
    return this.eventDescription
  }
  /** The same as getSummaryForDisplay(). */
  getSummary(): string {
    return this.getSummaryForDisplay()
  }
  isBackground(): boolean {
    return this.background
  }
  /** The seconds between runs within a minute (everySecond() … everyThirtySeconds()), or undefined. */
  getRepeatSeconds(): number | undefined {
    return this.repeatEverySeconds
  }
  /** Laravel's shouldRepeatNow(): an every-N-seconds event whose last run started N seconds ago or more. */
  shouldRepeatNow(now: number): boolean {
    return this.repeatEverySeconds !== undefined && this.lastChecked !== undefined && now - this.lastChecked >= this.repeatEverySeconds * 1000
  }

  /** Laravel's spliceIntoPosition(): replaces one cron field (0 = minute … 4 = day of the week). */
  private splice(index: number, value: string): this {
    return this.cron(spliceField(this.cronExpression, index, value))
  }

  private hourBased(minute: number | readonly number[], hours: string): this {
    return this.splice(0, list(minute)).splice(1, hours)
  }

  private atTime(time: string): this {
    const [minute, hour] = timeFields(time)
    return this.splice(0, minute).splice(1, hour)
  }

  private repeatEvery(seconds: number): this {
    if (60 % seconds !== 0) throw new RangeError(`The seconds [${seconds}] are not evenly divisible by 60.`)
    this.repeatEverySeconds = seconds
    return this.everyMinute()
  }

  /**
   * Minute precision: `now` is truncated to the start of its minute, since cron-parser's includesDate() also
   * compares seconds. Without timezone(), expressions are read in app.timezone (UTC by default), as in Laravel.
   * While the app is down for maintenance, only an evenInMaintenanceMode() event is due (Laravel's Event::isDue());
   * the caller reads the driver, once, and passes the answer.
   */
  isDue(now: Date, downForMaintenance = false): boolean {
    if (downForMaintenance && !this.maintenance) return false
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
    const parsed = CronExpressionParser.parse(this.cronExpression, { tz: this.zone() })
    if (!parsed.includesDate(minute)) return false
    if (this.betweenWindow && !this.isWithinWindow(this.betweenWindow, now)) return false
    return !this.unlessWindow || !this.isWithinWindow(this.unlessWindow, now)
  }

  /**
   * The latest minute after `from` and up to `to` at which this event was due, its between()/unlessBetween() windows
   * judged at that minute; undefined when there is none. Walks back from `to` (at most 10,000 due minutes).
   */
  dueAt(from: Date, to: Date): Date | undefined {
    const end = Math.floor(to.getTime() / 60_000) * 60_000
    const parsed = CronExpressionParser.parse(this.cronExpression, { tz: this.zone(), currentDate: new Date(end + 60_000) })
    for (let step = 0; step < 10_000; step++) {
      let minute: Date
      try {
        minute = parsed.prev().toDate()
      } catch {
        return undefined
      }
      if (minute.getTime() <= from.getTime()) return undefined
      if (this.betweenWindow && !this.isWithinWindow(this.betweenWindow, minute)) continue
      if (this.unlessWindow && this.isWithinWindow(this.unlessWindow, minute)) continue
      return minute
    }
    return undefined
  }

  private zone(): string {
    if (this.tz !== undefined) return this.tz
    const container = currentContainer()
    return container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<string>('app.timezone', 'UTC') : 'UTC'
  }

  /** Whether `now`, in the event's time zone, falls in the window (inclusive; one that crosses midnight too). */
  private isWithinWindow({ start, end }: { start: string; end: string }, now: Date): boolean {
    const current = minutesOf(now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: this.zone() }))
    const [from, to] = [minutesOf(start), minutesOf(end)]
    return from <= to ? current >= from && current <= to : current >= from || current <= to
  }

  /**
   * `startedAt` is the moment the scheduler found this event due. onOneServer() keys its lock on that minute, so
   * servers that start the event a little late still compete for the same slot, and the server that wins keeps the
   * slot for the event's every-N-seconds repetitions in that minute. `checkedAt` is when this run starts (a
   * repetition's own moment), from which the next repetition counts.
   *
   * Dispatches Laravel's scheduler events, so schedule:run, schedule:work and the Vercel cron all do: Skipped when a
   * filter holds it back; Starting, then Finished (with the runtime) and, if it failed, Failed. A task that throws
   * dispatches only Failed; one that exits non-zero, or returns false, Finished then Failed, as Laravel's runEvent().
   * A lock that holds it back dispatches nothing.
   */
  async run(startedAt: Date = new Date(), checkedAt: Date = startedAt): Promise<void> {
    this.lastChecked = checkedAt.getTime()
    if (!(await this.filtersPass())) {
      await dispatchScheduleEvent(new ScheduledTaskSkipped(this))
      return
    }

    // Laravel's order: the server lock (Schedule::serverShouldRun()) before the overlap lock (Event::run()), so the
    // overlap lock is only taken by the server that runs the event, and is released whatever the event does.
    if (this.oneServer) {
      const minuteSlot = Math.floor(startedAt.getTime() / 60_000)
      if (this.wonServerSlot !== minuteSlot) {
        const serverLock = this.acquireLock(`${this.mutexName()}:${minuteSlot}`, 3600)
        if (serverLock && !(await serverLock.get())) return
        this.wonServerSlot = minuteSlot
      }
    }

    let overlapLock: Lock | undefined
    if (this.overlapExpiryMinutes !== undefined) {
      overlapLock = this.acquireLock(this.mutexName(), this.overlapExpiryMinutes * 60)
      if (overlapLock && !(await overlapLock.get())) return
      this.heldOverlapLock = overlapLock
    }

    try {
      await dispatchScheduleEvent(new ScheduledTaskStarting(this))
      const start = performance.now()
      let failure: { error: unknown; exited: boolean } | undefined
      try {
        for (const callback of this.beforeCallbacks) await callback()
        failure = await this.execute()
        for (const callback of this.afterCallbacks) await callback(failure === undefined)
      } catch (error) {
        failure = { error, exited: false }
      }
      if (failure === undefined || failure.exited) {
        await dispatchScheduleEvent(new ScheduledTaskFinished(this, Math.round((performance.now() - start) / 10) / 100))
      }
      if (failure !== undefined) {
        await dispatchScheduleEvent(new ScheduledTaskFailed(this, failure.error))
        throw failure.error
      }
    } finally {
      if (overlapLock && this.heldOverlapLock === overlapLock) {
        this.heldOverlapLock = undefined
        await overlapLock.release()
      }
    }
  }

  /**
   * @internal schedule:work, stopped by a signal while this event runs: releases the overlap lock the run holds, so the
   * next start isn't blocked until the lock expires (24 hours by default).
   */
  async releaseOverlapLock(): Promise<void> {
    const lock = this.heldOverlapLock
    this.heldOverlapLock = undefined
    if (lock) await lock.release()
  }

  /**
   * Runs the event and says whether it failed. A command fails when it exits non-zero, and a closure when it throws or
   * returns false, as Laravel's CallbackEvent does. A job whose handler returns false failing is Oriel's own choice:
   * Laravel's Schedule::job() wraps the dispatch in a closure that returns nothing.
   */
  private async execute(): Promise<{ error: unknown; exited: boolean } | undefined> {
    try {
      if ((await this.executor()) === false) return { error: new Error(`${this.getSummaryForDisplay()} returned false.`), exited: true }
      return undefined
    } catch (error) {
      return { error, exited: error instanceof ScheduledExitError }
    }
  }

  /** Laravel's filtersPass(): every when() is true and no skip() is. */
  private async filtersPass(): Promise<boolean> {
    for (const filter of this.filters) if (!(await filter())) return false
    for (const reject of this.rejects) if (await reject()) return false
    return true
  }

  /**
   * Follows Laravel: a command event's mutex is `sha1(expression + full command
   * string incl. parameters)` (Laravel's `Event::mutexName()`) — no `name()` required. A closure event (`call()`/
   * `job()`) has no command string, so its mutex is `sha1(name())` (Laravel's `CallbackEvent::mutexName()`, which
   * reads the description `name()` also writes), and `sha1('')` while it has no name, as Laravel's
   * (`requireLockableName()` keeps an unnamed closure from ever taking the lock).
   */
  mutexName(): string {
    const key = this.commandString !== undefined ? this.cronExpression + this.commandString : (this.eventName ?? '')
    return `framework/schedule-${sha1(key)}`
  }

  /**
   * Command events never need a name: their mutex is derived from the expression + command string. Closure events
   * (`call()`/`job()`) must call `name()` before `withoutOverlapping()`/`onOneServer()`, exactly like Laravel's
   * `CallbackEvent`, which throws the same message if you don't.
   */
  private requireLockableName(method: 'withoutOverlapping' | 'onOneServer'): void {
    if (this.commandString !== undefined) return
    if (this.eventName !== undefined) return
    throw new ScheduleNameRequiredError(method)
  }

  /** undefined when CacheManager isn't bound, so callers just skip locking. */
  private acquireLock(name: string, seconds: number): Lock | undefined {
    const container = currentContainer()
    if (!container?.bound(CacheManager)) return undefined
    return container.make(CacheManager).lock(name, seconds)
  }
}

export class ScheduleImpl implements ScheduleContract {
  private readonly scheduledEvents: ScheduledEventImpl[] = []

  command(command: string, parameters: string[] = []): ScheduledEventContract {
    const argv = [...command.trim().split(/\s+/).filter(Boolean), ...parameters]
    const commandString = argv.join(' ')
    const execute = async () => {
      const code = await inject(ConsoleKernel).handle(argv)
      if (code !== 0) throw new ScheduledExitError(`"${commandString}" exited with code ${code}.`)
    }
    return this.push(new ScheduledEventImpl(execute, commandString).description(command))
  }

  /**
   * Like Laravel's Schedule::job(): a queueable job is queued (with the overrides), any other job runs now. Laravel
   * also names the event after the job class by default, so `withoutOverlapping()`/`onOneServer()` work without an
   * explicit `name()` call.
   */
  job(job: Job, queue?: string, connection?: string): ScheduledEventContract {
    return this.push(
      new ScheduledEventImpl(() => {
        const bus = inject(BusDispatcher)
        // Decided before the overrides: setting `queue` would itself make the job look queueable.
        if (!isQueueable(job)) return bus.dispatchSync(job)
        if (queue !== undefined) job.queue = queue
        if (connection !== undefined) job.connection = connection
        return bus.dispatch(job)
      })
        .name(job.constructor.name)
        .description(job.constructor.name),
    )
  }

  call(callback: () => unknown | Promise<unknown>): ScheduledEventContract {
    return this.push(new ScheduledEventImpl(callback).description('Closure'))
  }

  events(): ScheduledEventContract[] {
    return [...this.scheduledEvents]
  }

  dueEvents(now: Date, downForMaintenance = false): ScheduledEventContract[] {
    return this.scheduledEvents.filter((event) => event.isDue(now, downForMaintenance))
  }

  dueBetween(from: Date, to: Date): ScheduledEventContract[] {
    return this.scheduledEvents.filter((event) => event.dueAt(from, to) !== undefined)
  }

  private push(event: ScheduledEventImpl): ScheduledEventImpl {
    this.scheduledEvents.push(event)
    return event
  }
}
