import { createHash } from 'node:crypto'
import type {
  Job,
  Lock,
  Schedule as ScheduleContract,
  ScheduledEvent as ScheduledEventContract,
} from '@orieljs/contracts'
import { BusDispatcher, CacheManager, ConfigRepository, ConsoleKernel } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { CronExpressionParser } from 'cron-parser'
import { ScheduleNameRequiredError } from './errors'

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

function parseTime(time: string): [minute: string, hour: string] {
  const [hour = '0', minute = '0'] = time.split(':')
  return [minute, hour]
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
  private overlapExpiryMinutes: number | undefined
  private oneServer = false
  private background = false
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
    return this.cron('* * * * *')
  }
  everyFiveMinutes(): this {
    return this.cron('*/5 * * * *')
  }
  everyFifteenMinutes(): this {
    return this.cron('*/15 * * * *')
  }
  everyThirtyMinutes(): this {
    return this.cron('0,30 * * * *')
  }
  hourly(): this {
    return this.cron('0 * * * *')
  }
  hourlyAt(minute: number): this {
    return this.cron(`${minute} * * * *`)
  }
  daily(): this {
    return this.cron('0 0 * * *')
  }
  dailyAt(time: string): this {
    const [minute, hour] = parseTime(time)
    return this.cron(`${minute} ${hour} * * *`)
  }
  twiceDaily(first = 1, second = 13): this {
    return this.cron(`0 ${first},${second} * * *`)
  }
  weekly(): this {
    return this.cron('0 0 * * 0')
  }
  weeklyOn(day: number, time = '0:0'): this {
    const [minute, hour] = parseTime(time)
    return this.cron(`${minute} ${hour} * * ${day}`)
  }
  monthly(): this {
    return this.cron('0 0 1 * *')
  }
  monthlyOn(day = 1, time = '0:0'): this {
    const [minute, hour] = parseTime(time)
    return this.cron(`${minute} ${hour} ${day} * *`)
  }
  yearly(): this {
    return this.cron('0 0 1 1 *')
  }
  weekdays(): this {
    return this.cron(spliceField(this.cronExpression, 4, '1-5'))
  }
  weekends(): this {
    return this.cron(spliceField(this.cronExpression, 4, '0,6'))
  }
  timezone(timezone: string): this {
    this.tz = timezone
    return this
  }
  between(start: string, end: string): this {
    this.betweenWindow = { start, end }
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

  /**
   * Minute precision: `now` is truncated to the start of its minute, since cron-parser's includesDate() also
   * compares seconds. Without timezone(), expressions are read in app.timezone (UTC by default), as in Laravel.
   */
  isDue(now: Date): boolean {
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
    const parsed = CronExpressionParser.parse(this.cronExpression, { tz: this.zone() })
    if (!parsed.includesDate(minute)) return false
    return !this.betweenWindow || this.isWithinWindow(now)
  }

  private zone(): string {
    if (this.tz !== undefined) return this.tz
    const container = currentContainer()
    return container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<string>('app.timezone', 'UTC') : 'UTC'
  }

  private isWithinWindow(now: Date): boolean {
    const { start, end } = this.betweenWindow!
    const format = (d: Date) =>
      d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: this.zone() })
    const current = format(now)
    return start <= end ? current >= start && current <= end : current >= start || current <= end
  }

  /**
   * `startedAt` is the moment the scheduler found this event due. onOneServer() keys its lock on that minute, so
   * servers that start the event a little late still compete for the same slot.
   */
  async run(startedAt: Date = new Date()): Promise<void> {
    for (const filter of this.filters) if (!(await filter())) return
    for (const reject of this.rejects) if (await reject()) return

    let overlapLock: Lock | undefined
    if (this.overlapExpiryMinutes !== undefined) {
      overlapLock = this.acquireLock(this.mutexName(), this.overlapExpiryMinutes * 60)
      if (overlapLock && !(await overlapLock.get())) return
    }

    if (this.oneServer) {
      const minuteSlot = Math.floor(startedAt.getTime() / 60_000)
      const serverLock = this.acquireLock(`${this.mutexName()}:${minuteSlot}`, 3600)
      if (serverLock && !(await serverLock.get())) {
        if (overlapLock) await overlapLock.release()
        return
      }
    }

    try {
      await this.executor()
    } finally {
      if (overlapLock) await overlapLock.release()
    }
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
      if (code !== 0) throw new Error(`"${commandString}" exited with code ${code}.`)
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

  dueEvents(now: Date): ScheduledEventContract[] {
    return this.scheduledEvents.filter((event) => event.isDue(now))
  }

  private push(event: ScheduledEventImpl): ScheduledEventImpl {
    this.scheduledEvents.push(event)
    return event
  }
}
