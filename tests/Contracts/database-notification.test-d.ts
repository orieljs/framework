import type { DatabaseNotification, ModelInstance } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('a stored notification is a model with snake_case columns', () => {
  expectTypeOf<DatabaseNotification>().toMatchTypeOf<ModelInstance>()
  expectTypeOf<DatabaseNotification['id']>().toEqualTypeOf<string>()
  expectTypeOf<DatabaseNotification['type']>().toEqualTypeOf<string>()
  expectTypeOf<DatabaseNotification['data']>().toEqualTypeOf<Record<string, unknown>>()
  expectTypeOf<DatabaseNotification['read_at']>().toEqualTypeOf<Date | null>()
  expectTypeOf<DatabaseNotification['created_at']>().toEqualTypeOf<Date | null>()
  expectTypeOf<DatabaseNotification['markAsRead']>().toEqualTypeOf<() => Promise<void>>()
  expectTypeOf<DatabaseNotification['markAsUnread']>().toEqualTypeOf<() => Promise<void>>()
  expectTypeOf<DatabaseNotification['read']>().toEqualTypeOf<() => boolean>()
  expectTypeOf<DatabaseNotification['unread']>().toEqualTypeOf<() => boolean>()
})

test('a model names its morph type', () => {
  expectTypeOf<ModelInstance['getMorphClass']>().toEqualTypeOf<() => string>()
})
