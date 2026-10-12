import type { ScheduledEvent } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('the scheduled event contract carries what it runs and its overlap lock', () => {
  expectTypeOf<ScheduledEvent['command']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<ScheduledEvent['preventsOverlapping']>().toEqualTypeOf<boolean>()
  expectTypeOf<ScheduledEvent['expiresAt']>().toEqualTypeOf<number>()
  expectTypeOf<ScheduledEvent['mutexName']>().toEqualTypeOf<() => string>()
  expectTypeOf<ScheduledEvent['getSummaryForDisplay']>().toEqualTypeOf<() => string>()
})
