import { join } from 'node:path'
import { Model } from '@orieljs/database'
import { now } from '@orieljs/support'
import { freezeSecond, freezeTime, TestCase, travel, travelBack, travelTo, Wormhole, type TestHooks } from '@orieljs/testing'
import { afterEach, describe, expect, test } from 'vitest'

const RealDate = Date
const at = new Date('2026-10-11T08:30:00.000Z')
const iso = () => new Date().toISOString()

afterEach(() => travelBack())

describe('travelTo()', () => {
  test('moves new Date(), Date.now() and now() to the date, and holds them there', async () => {
    travelTo(at)
    expect(iso()).toBe('2026-10-11T08:30:00.000Z')
    expect(Date.now()).toBe(at.getTime())
    expect(now().toISOString()).toBe('2026-10-11T08:30:00.000Z')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(Date.now()).toBe(at.getTime())
  })

  test('takes a Date, an ISO string or milliseconds', () => {
    travelTo('2026-01-02T03:04:05.000Z')
    expect(iso()).toBe('2026-01-02T03:04:05.000Z')
    travelTo(at.getTime())
    expect(iso()).toBe('2026-10-11T08:30:00.000Z')
    expect(() => travelTo('not a date')).toThrow('Invalid date: not a date')
  })

  test('leaves the rest of Date alone: dates with arguments, Date(), instanceof, the statics', () => {
    travelTo(at)
    expect(new Date(2020, 0, 1).getFullYear()).toBe(2020)
    expect(new Date('2020-05-06T00:00:00Z').toISOString()).toBe('2020-05-06T00:00:00.000Z')
    expect(Date()).toBe(new RealDate(at).toString())
    expect(new Date()).toBeInstanceOf(Date)
    expect(new Date()).toBeInstanceOf(RealDate)
    expect(Date.UTC(2026, 0, 1)).toBe(RealDate.UTC(2026, 0, 1))
    expect(Date.parse('2026-01-01T00:00:00Z')).toBe(RealDate.parse('2026-01-01T00:00:00Z'))
    class Stamp extends Date {}
    expect(new Stamp().toISOString()).toBe('2026-10-11T08:30:00.000Z')
    expect(new Stamp()).toBeInstanceOf(Stamp)
  })

  test("with a callback: runs it at that time, returns what it returns, then travels back (Laravel's travelTo($date, $callback))", async () => {
    expect(travelTo(at, (date) => [date.toISOString(), iso()])).toEqual(['2026-10-11T08:30:00.000Z', '2026-10-11T08:30:00.000Z'])
    expect(Date).toBe(RealDate)
    const later = await travelTo(at, async () => {
      await Promise.resolve()
      return iso()
    })
    expect(later).toBe('2026-10-11T08:30:00.000Z')
    expect(Date).toBe(RealDate)
    expect(() => travelTo(at, () => { throw new Error('inside') })).toThrow('inside')
    expect(Date).toBe(RealDate)
  })

  test('model timestamps use the travelled time', () => {
    class TravelPost extends Model {}
    travelTo('2026-10-11T08:30:45.678Z')
    expect(new TravelPost().freshTimestamp().toISOString()).toBe('2026-10-11T08:30:45.000Z')
  })
})

describe('travel()', () => {
  test.each([
    ['milliseconds', 250, '2026-10-11T08:30:00.250Z'],
    ['seconds', 30, '2026-10-11T08:30:30.000Z'],
    ['minutes', 5, '2026-10-11T08:35:00.000Z'],
    ['hours', -2, '2026-10-11T06:30:00.000Z'],
    ['days', 3, '2026-10-14T08:30:00.000Z'],
    ['weeks', 1, '2026-10-18T08:30:00.000Z'],
    ['months', 2, '2026-12-11T08:30:00.000Z'],
    ['years', 1, '2027-10-11T08:30:00.000Z'],
  ] as const)('travel(n).%s() moves the time on by n of them (a negative n goes back)', (unit, value, expected) => {
    travelTo(at)
    travel(value)[unit]()
    expect(iso()).toBe(expected)
  })

  test('the singular names are the same, and a later travel builds on the last one', () => {
    travelTo(at)
    travel(1).minute()
    travel(1).hour()
    travel(1).day()
    expect(iso()).toBe('2026-10-12T09:31:00.000Z')
    for (const unit of ['millisecond', 'second', 'week', 'month', 'year'] as const) expect(typeof new Wormhole(1)[unit]).toBe('function')
  })

  test('months and years overflow as Carbon does: 31 January plus a month is 3 March', () => {
    travelTo('2026-01-31T12:00:00.000Z')
    travel(1).months()
    expect(iso()).toBe('2026-03-03T12:00:00.000Z')
    travelTo('2028-02-29T12:00:00.000Z')
    travel(1).years()
    expect(iso()).toBe('2029-03-01T12:00:00.000Z')
  })

  test('from the real time when not travelling yet', () => {
    const before = RealDate.now()
    travel(1).hours()
    expect(Date.now() - before).toBeGreaterThanOrEqual(3_600_000)
    expect(Date.now() - before).toBeLessThan(3_660_000)
  })

  test('with a callback: runs it there, returns its result, then travels back to the real time', () => {
    travelTo(at)
    expect(travel(10).minutes(() => iso())).toBe('2026-10-11T08:40:00.000Z')
    expect(Date).toBe(RealDate)
    expect(Math.abs(Date.now() - RealDate.now())).toBeLessThan(1000)
  })
})

describe('travelBack(), freezeTime() and freezeSecond()', () => {
  test('travelBack() restores the real Date and returns the real time', () => {
    travelTo(at)
    const back = travelBack()
    expect(Date).toBe(RealDate)
    expect(Math.abs(back.getTime() - RealDate.now())).toBeLessThan(1000)
    expect(Math.abs(Date.now() - RealDate.now())).toBeLessThan(1000)
  })

  test('freezeTime() holds the current time and returns it; with a callback it returns the callback\'s result', async () => {
    const frozen = freezeTime()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(Date.now()).toBe(frozen.getTime())
    travelBack()
    travelTo(at)
    expect(freezeTime((time) => time.toISOString())).toBe('2026-10-11T08:30:00.000Z')
    expect(Date).toBe(RealDate)
  })

  test('freezeSecond() holds the current second, its milliseconds cut', () => {
    travelTo('2026-10-11T08:30:00.789Z')
    expect(freezeSecond().toISOString()).toBe('2026-10-11T08:30:00.000Z')
    expect(iso()).toBe('2026-10-11T08:30:00.000Z')
  })
})

describe('on the test case', () => {
  class TimeTest extends TestCase {
    protected override basePath(): string {
      return join(import.meta.dirname, 'fixtures/app')
    }
  }

  function manualHooks(): TestHooks & { before: Array<() => unknown>; after: Array<() => unknown> } {
    const before: Array<() => unknown> = []
    const after: Array<() => unknown> = []
    return { before, after, beforeEach: (fn) => void before.push(fn), afterEach: (fn) => void after.push(fn) }
  }

  test('this.travelTo(), this.travel(), this.freezeTime() and this.travelBack(); each test ends in the real time', async () => {
    const hooks = manualHooks()
    const t = TimeTest.boot({ hooks })
    for (const fn of hooks.before) await fn()
    t.travelTo(at)
    t.travel(5).minutes()
    expect(iso()).toBe('2026-10-11T08:35:00.000Z')
    expect(t.freezeTime().toISOString()).toBe('2026-10-11T08:35:00.000Z')
    expect(t.travelBack()).toBeInstanceOf(Date)
    t.travelTo(at)
    for (const fn of hooks.after) await fn()
    expect(Date).toBe(RealDate)
  })
})
