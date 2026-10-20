import { ScheduleImpl, type ScheduledEventImpl } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

const event = (): ScheduledEventImpl => new ScheduleImpl().call(() => {}) as ScheduledEventImpl

describe("every frequency helper writes Laravel's cron expression", () => {
  const cases: Array<[name: string, build: (e: ScheduledEventImpl) => ScheduledEventImpl, expression: string]> = [
    ['everyTwoMinutes', (e) => e.everyTwoMinutes(), '*/2 * * * *'],
    ['everyThreeMinutes', (e) => e.everyThreeMinutes(), '*/3 * * * *'],
    ['everyFourMinutes', (e) => e.everyFourMinutes(), '*/4 * * * *'],
    ['everyTenMinutes', (e) => e.everyTenMinutes(), '*/10 * * * *'],
    ['everyThirtyMinutes', (e) => e.everyThirtyMinutes(), '*/30 * * * *'],
    ['hourlyAt([15, 45])', (e) => e.hourlyAt([15, 45]), '15,45 * * * *'],
    ['everyOddHour()', (e) => e.everyOddHour(), '0 1-23/2 * * *'],
    ['everyTwoHours(30)', (e) => e.everyTwoHours(30), '30 */2 * * *'],
    ['everyThreeHours()', (e) => e.everyThreeHours(), '0 */3 * * *'],
    ['everyFourHours()', (e) => e.everyFourHours(), '0 */4 * * *'],
    ['everySixHours([0, 30])', (e) => e.everySixHours([0, 30]), '0,30 */6 * * *'],
    ["at('9:05')", (e) => e.at('9:05'), '5 9 * * *'],
    ["dailyAt('09:00')", (e) => e.dailyAt('09:00'), '0 9 * * *'],
    ['twiceDailyAt(3, 15, 30)', (e) => e.twiceDailyAt(3, 15, 30), '30 3,15 * * *'],
    ['mondays', (e) => e.mondays(), '* * * * 1'],
    ['tuesdays', (e) => e.tuesdays(), '* * * * 2'],
    ['wednesdays', (e) => e.wednesdays(), '* * * * 3'],
    ['thursdays', (e) => e.thursdays(), '* * * * 4'],
    ['fridays', (e) => e.fridays(), '* * * * 5'],
    ['saturdays', (e) => e.saturdays(), '* * * * 6'],
    ['sundays', (e) => e.sundays(), '* * * * 0'],
    ['weekends', (e) => e.weekends(), '* * * * 6,0'],
    ["weeklyOn([1, 5], '8:30')", (e) => e.weeklyOn([1, 5], '8:30'), '30 8 * * 1,5'],
    ["twiceMonthly(1, 16, '13:00')", (e) => e.twiceMonthly(1, 16, '13:00'), '0 13 1,16 * *'],
    ["lastDayOfMonth('23:00')", (e) => e.lastDayOfMonth('23:00'), '0 23 L * *'],
    ['quarterly', (e) => e.quarterly(), '0 0 1 1-12/3 *'],
    ["quarterlyOn(4, '8:00')", (e) => e.quarterlyOn(4, '8:00'), '0 8 4 1-12/3 *'],
    ["yearlyOn(6, 1, '17:00')", (e) => e.yearlyOn(6, 1, '17:00'), '0 17 1 6 *'],
    ['days(1, 3)', (e) => e.days(1, 3), '* * * * 1,3'],
    ['days([0, 6])', (e) => e.days([0, 6]), '* * * * 0,6'],
  ]
  test.each(cases)('%s', (_name, build, expression) => expect(build(event()).expression).toBe(expression))
})

describe('helpers change only their own fields, so they combine in either order (as in Laravel)', () => {
  test('daily, hourly, weekly, monthly and yearly keep the days chosen before them', () => {
    expect(event().weekdays().daily().expression).toBe('0 0 * * 1-5')
    expect(event().daily().weekdays().expression).toBe('0 0 * * 1-5')
    expect(event().mondays().at('9:00').expression).toBe('0 9 * * 1')
    expect(event().weekends().hourly().expression).toBe('0 * * * 6,0')
    expect(event().weekdays().twiceDaily().expression).toBe('0 1,13 * * 1-5')
    expect(event().cron('* * * 6 *').monthly().expression).toBe('0 0 1 6 *')
    expect(event().fridays().weekly().expression).toBe('0 0 * * 0')
    expect(event().quarterly().yearly().expression).toBe('0 0 1 1 *')
  })
})

describe('every N seconds', () => {
  test('due every minute, repeating every N seconds', () => {
    for (const [build, seconds] of [
      [(e: ScheduledEventImpl) => e.everySecond(), 1],
      [(e: ScheduledEventImpl) => e.everyTwoSeconds(), 2],
      [(e: ScheduledEventImpl) => e.everyFiveSeconds(), 5],
      [(e: ScheduledEventImpl) => e.everyTenSeconds(), 10],
      [(e: ScheduledEventImpl) => e.everyFifteenSeconds(), 15],
      [(e: ScheduledEventImpl) => e.everyTwentySeconds(), 20],
      [(e: ScheduledEventImpl) => e.everyThirtySeconds(), 30],
    ] as const) {
      const repeating = build(event())
      expect(repeating.expression).toBe('* * * * *')
      expect(repeating.getRepeatSeconds()).toBe(seconds)
    }
    expect(event().everyMinute().getRepeatSeconds()).toBeUndefined()
    expect(event().cron('0 * * * *').everyTenSeconds().expression).toBe('* * * * *')
  })
})

describe('when they are due', () => {
  test('lastDayOfMonth() is due on the last day of every month', () => {
    const e = event().timezone('UTC').lastDayOfMonth('23:00')
    expect(e.isDue(new Date('2026-02-28T23:00:00Z'))).toBe(true)
    expect(e.isDue(new Date('2026-02-27T23:00:00Z'))).toBe(false)
    expect(e.isDue(new Date('2026-04-30T23:00:00Z'))).toBe(true)
    expect(e.isDue(new Date('2028-02-29T23:00:00Z'))).toBe(true)
  })

  test('unlessBetween() skips a window, one that crosses midnight included', () => {
    const e = event().timezone('UTC').everyMinute().unlessBetween('23:00', '4:00')
    expect(e.isDue(new Date('2026-01-01T02:00:00Z'))).toBe(false)
    expect(e.isDue(new Date('2026-01-01T23:30:00Z'))).toBe(false)
    expect(e.isDue(new Date('2026-01-01T12:00:00Z'))).toBe(true)
    const day = event().timezone('UTC').hourly().unlessBetween('9:00', '17:00')
    expect(day.isDue(new Date('2026-01-01T12:00:00Z'))).toBe(false)
    expect(day.isDue(new Date('2026-01-01T18:00:00Z'))).toBe(true)
  })

  test('quarterly is due on the first day of January, April, July and October', () => {
    const e = event().timezone('UTC').quarterly()
    expect(['2026-01-01', '2026-04-01', '2026-07-01', '2026-10-01'].every((day) => e.isDue(new Date(`${day}T00:00:00Z`)))).toBe(true)
    expect(e.isDue(new Date('2026-05-01T00:00:00Z'))).toBe(false)
  })
})
