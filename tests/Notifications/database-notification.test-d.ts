import type { DatabaseNotification as DatabaseNotificationContract } from '@orieljs/contracts'
import type { Collection } from '@orieljs/collections'
import type { DatabaseNotification, DatabaseNotificationCollection } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

test('the model is the stored notification of the contract', () => {
  expectTypeOf<DatabaseNotification>().toMatchTypeOf<DatabaseNotificationContract>()
  expectTypeOf<DatabaseNotification['read_at']>().toEqualTypeOf<Date | null>()
  expectTypeOf<DatabaseNotification['data']>().toEqualTypeOf<Record<string, unknown>>()
  expectTypeOf<DatabaseNotificationCollection>().toMatchTypeOf<Collection<DatabaseNotification>>()
  expectTypeOf<DatabaseNotificationCollection['markAsRead']>().toEqualTypeOf<() => Promise<void>>()
})
