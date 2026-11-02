import { ScheduleImpl } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

const at = (iso: string) => new Date(iso)

describe('Schedule.dueBetween', () => {
  test('an hourly task due in a day-long interval is returned once', () => {
    const schedule = new ScheduleImpl()
    const hourly = schedule.call(() => {}).hourly()
    expect(schedule.dueBetween(at('2026-11-01T03:00Z'), at('2026-11-02T03:00Z'))).toEqual([hourly])
  })

  test('a daily task at 02:00 is due when the interval holds 02:00, not otherwise', () => {
    const schedule = new ScheduleImpl()
    schedule.call(() => {}).dailyAt('02:00')
    expect(schedule.dueBetween(at('2026-11-02T01:00Z'), at('2026-11-02T03:00Z'))).toHaveLength(1)
    expect(schedule.dueBetween(at('2026-11-02T02:00Z'), at('2026-11-02T03:00Z'))).toHaveLength(0)
  })

  test('windows and time zones are judged at the due minute', () => {
    const windowed = new ScheduleImpl()
    windowed.call(() => {}).hourly().between('09:00', '10:00')
    expect(windowed.dueBetween(at('2026-11-02T00:00Z'), at('2026-11-03T00:00Z'))).toHaveLength(1)
    expect(windowed.dueBetween(at('2026-11-02T11:00Z'), at('2026-11-02T23:00Z'))).toHaveLength(0)

    const zoned = new ScheduleImpl()
    zoned.call(() => {}).dailyAt('08:00').timezone('Asia/Kolkata')
    expect(zoned.dueBetween(at('2026-11-02T02:00Z'), at('2026-11-02T03:00Z'))).toHaveLength(1)
    expect(zoned.dueBetween(at('2026-11-02T03:00Z'), at('2026-11-02T04:00Z'))).toHaveLength(0)
  })
})
