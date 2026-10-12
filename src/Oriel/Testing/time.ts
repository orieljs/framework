/** A date the tests travel to: a Date, an ISO string or milliseconds since the epoch. */
export type TravelDate = Date | string | number

/** The Date in place before the first travel; travelBack() puts it back. */
let original: DateConstructor | undefined
/** Where the clock stands while travelling (milliseconds since the epoch), like Carbon::setTestNow(). */
let testNow: number | undefined

const realDate = (): DateConstructor => original ?? globalThis.Date

/**
 * Swaps in a Date whose `new Date()`, `Date()` and `Date.now()` read the test time. Everything else (dates with
 * arguments, the statics, instanceof, the prototype) is the original Date's.
 */
function install(): void {
  if (original !== undefined) return
  const Real = (original = globalThis.Date)
  const current = (): number => testNow ?? Real.now()
  const Travelling: DateConstructor = new Proxy(Real, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length === 0 ? [current()] : args, newTarget === Travelling ? target : newTarget) as object,
    apply: (target) => new target(current()).toString(),
    get: (target, property) => (property === 'now' ? current : Reflect.get(target, property, target)),
  })
  globalThis.Date = Travelling
}

function setTestNow(date: TravelDate): Date {
  const time = new (realDate())(date).getTime()
  if (Number.isNaN(time)) throw new TypeError(`Invalid date: ${String(date)}`)
  install()
  testNow = time
  return new (realDate())(time)
}

/** Runs `callback`, then travels back to the real time: once it returns, or once its promise settles. */
function thenTravelBack<R>(callback: () => R): R {
  let result: R
  try {
    result = callback()
  } catch (error) {
    travelBack()
    throw error
  }
  if (result instanceof Promise) return result.finally(travelBack) as R
  travelBack()
  return result
}

/**
 * Laravel's travelTo(): the clock stands at `date` (new Date(), Date.now() and now() all read it) until travelBack().
 * With a callback, it runs there and the clock travels back after it; its result is returned.
 */
export function travelTo(date: TravelDate): void
export function travelTo<R>(date: TravelDate, callback: (date: Date) => R): R
export function travelTo<R>(date: TravelDate, callback?: (date: Date) => R): R | void {
  const at = setTestNow(date)
  if (callback) return thenTravelBack(() => callback(at))
}

/** Laravel's travelBack(): the real clock again. Returns the real time. */
export function travelBack(): Date {
  if (original !== undefined) globalThis.Date = original
  original = undefined
  testNow = undefined
  return new Date()
}

/** Laravel's freezeTime(): holds the clock where it is now. Returns that time, or the callback's result. */
export function freezeTime(): Date
export function freezeTime<R>(callback: (date: Date) => R): R
export function freezeTime<R>(callback?: (date: Date) => R): Date | R {
  const at = new (realDate())(testNow ?? Date.now())
  if (callback) return travelTo(at, callback)
  travelTo(at)
  return at
}

/** Laravel's freezeSecond(): freezeTime() at the start of the current second. */
export function freezeSecond(): Date
export function freezeSecond<R>(callback: (date: Date) => R): R
export function freezeSecond<R>(callback?: (date: Date) => R): Date | R {
  const at = new (realDate())(testNow ?? Date.now())
  at.setMilliseconds(0)
  if (callback) return travelTo(at, callback)
  travelTo(at)
  return at
}

/** Laravel's travel(5).minutes(): moves the clock on (a negative value moves it back) from where it stands. */
export function travel(value: number): Wormhole {
  return new Wormhole(value)
}

/**
 * Laravel's Wormhole: each unit moves the clock by `value` of it (months and years overflow as Carbon's do: 31 January
 * plus a month is 3 March), in UTC. With a callback, it runs there, the clock travels back after it, and its result is
 * returned. JavaScript dates hold milliseconds, so there are no microseconds.
 */
export class Wormhole {
  constructor(readonly value: number) {}

  millisecond(): void
  millisecond<R>(callback: () => R): R
  millisecond<R>(callback?: () => R): R | void {
    return this.milliseconds(callback as () => R)
  }

  milliseconds(): void
  milliseconds<R>(callback: () => R): R
  milliseconds<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setTime(date.getTime() + this.value), callback)
  }

  second(): void
  second<R>(callback: () => R): R
  second<R>(callback?: () => R): R | void {
    return this.seconds(callback as () => R)
  }

  seconds(): void
  seconds<R>(callback: () => R): R
  seconds<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setTime(date.getTime() + this.value * 1000), callback)
  }

  minute(): void
  minute<R>(callback: () => R): R
  minute<R>(callback?: () => R): R | void {
    return this.minutes(callback as () => R)
  }

  minutes(): void
  minutes<R>(callback: () => R): R
  minutes<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setTime(date.getTime() + this.value * 60_000), callback)
  }

  hour(): void
  hour<R>(callback: () => R): R
  hour<R>(callback?: () => R): R | void {
    return this.hours(callback as () => R)
  }

  hours(): void
  hours<R>(callback: () => R): R
  hours<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setTime(date.getTime() + this.value * 3_600_000), callback)
  }

  day(): void
  day<R>(callback: () => R): R
  day<R>(callback?: () => R): R | void {
    return this.days(callback as () => R)
  }

  days(): void
  days<R>(callback: () => R): R
  days<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setUTCDate(date.getUTCDate() + this.value), callback)
  }

  week(): void
  week<R>(callback: () => R): R
  week<R>(callback?: () => R): R | void {
    return this.weeks(callback as () => R)
  }

  weeks(): void
  weeks<R>(callback: () => R): R
  weeks<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setUTCDate(date.getUTCDate() + this.value * 7), callback)
  }

  month(): void
  month<R>(callback: () => R): R
  month<R>(callback?: () => R): R | void {
    return this.months(callback as () => R)
  }

  months(): void
  months<R>(callback: () => R): R
  months<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setUTCMonth(date.getUTCMonth() + this.value), callback)
  }

  year(): void
  year<R>(callback: () => R): R
  year<R>(callback?: () => R): R | void {
    return this.years(callback as () => R)
  }

  years(): void
  years<R>(callback: () => R): R
  years<R>(callback?: () => R): R | void {
    return this.#move((date) => date.setUTCFullYear(date.getUTCFullYear() + this.value), callback)
  }

  /** Laravel's Wormhole::back(). */
  static back(): Date {
    return travelBack()
  }

  #move<R>(step: (date: Date) => unknown, callback: (() => R) | undefined): R | void {
    const date = new (realDate())(testNow ?? Date.now())
    step(date)
    setTestNow(date)
    if (callback) return thenTravelBack(callback)
  }
}
