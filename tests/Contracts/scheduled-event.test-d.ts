import type { Schedule, ScheduledEvent } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test("a scheduled event has every one of Laravel's frequency helpers, each returning the event", () => {
  const schedule = {} as Schedule
  const event = schedule.command('reports:send')
  expectTypeOf(event.everyTenSeconds().everyTwoMinutes().everyTwoHours(15).mondays().at('9:30')).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.twiceDailyAt(1, 13, 15).twiceMonthly(1, 16, '13:00').lastDayOfMonth('23:00')).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.quarterly().quarterlyOn(4, '8:00').yearlyOn(6, 1, '17:00').days([1, 3]).days(0, 6)).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.hourlyAt([15, 45]).everyOddHour().weeklyOn([1, 5], '8:00').unlessBetween('23:00', '4:00')).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.everySecond().everyTwoSeconds().everyFiveSeconds().everyFifteenSeconds().everyTwentySeconds().everyThirtySeconds()).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.everyThreeMinutes().everyFourMinutes().everyTenMinutes().everyThreeHours().everyFourHours().everySixHours()).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.tuesdays().wednesdays().thursdays().fridays().saturdays().sundays()).toEqualTypeOf<ScheduledEvent>()
})

test('a scheduled event takes before, after, then, onSuccess and onFailure callbacks', () => {
  const event = ({} as Schedule).call(() => {})
  const hook = async () => {}
  expectTypeOf(event.before(hook).after(() => 1).then(hook).onSuccess(hook).onFailure(() => undefined)).toEqualTypeOf<ScheduledEvent>()
  expectTypeOf(event.onFailure).parameter(0).toEqualTypeOf<() => unknown>()
})
