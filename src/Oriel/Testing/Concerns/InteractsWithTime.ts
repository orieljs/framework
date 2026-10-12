import { freezeSecond, freezeTime, travel, travelBack, travelTo, type TravelDate, type Wormhole } from '../time'
import { InteractsWithConsole } from './InteractsWithConsole'

/**
 * Laravel's InteractsWithTime: `t.travelTo(date)`, `t.travel(5).minutes()`, `t.freezeTime()`, `t.travelBack()`.
 * The functions of the same names do the same outside a test case. A test case's tearDown travels back, so each of its
 * tests ends in the real time; with the plain functions, call `travelBack()` in your own `afterEach()` or pass a callback.
 */
export abstract class InteractsWithTime extends InteractsWithConsole {
  travelTo(date: TravelDate): void
  travelTo<R>(date: TravelDate, callback: (date: Date) => R): R
  travelTo<R>(date: TravelDate, callback?: (date: Date) => R): R | void {
    return callback ? travelTo(date, callback) : travelTo(date)
  }

  travel(value: number): Wormhole {
    return travel(value)
  }

  travelBack(): Date {
    return travelBack()
  }

  freezeTime(): Date
  freezeTime<R>(callback: (date: Date) => R): R
  freezeTime<R>(callback?: (date: Date) => R): Date | R {
    return callback ? freezeTime(callback) : freezeTime()
  }

  freezeSecond(): Date
  freezeSecond<R>(callback: (date: Date) => R): R
  freezeSecond<R>(callback?: (date: Date) => R): Date | R {
    return callback ? freezeSecond(callback) : freezeSecond()
  }

  override async tearDown(): Promise<void> {
    try {
      await super.tearDown()
    } finally {
      travelBack()
    }
  }
}
