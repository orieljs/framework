import type { Session } from '@orieljs/contracts'
import { Store } from '@orieljs/session'
import { expectTypeOf, test } from 'vitest'

test("the contract has the store's key helpers: only, except, exists, missing, increment, decrement, remove", () => {
  expectTypeOf<Session['only']>().toEqualTypeOf<(keys: string[]) => Record<string, unknown>>()
  expectTypeOf<Session['except']>().toEqualTypeOf<(keys: string[]) => Record<string, unknown>>()
  expectTypeOf<Session['exists']>().toEqualTypeOf<(...keys: string[]) => boolean>()
  expectTypeOf<Session['missing']>().toEqualTypeOf<(...keys: string[]) => boolean>()
  expectTypeOf<Session['increment']>().toEqualTypeOf<(key: string, amount?: number) => number>()
  expectTypeOf<Session['decrement']>().toEqualTypeOf<(key: string, amount?: number) => number>()
  expectTypeOf<Session['remove']>().toEqualTypeOf<<T = unknown>(key: string) => T>()
})

test('the store is the contract', () => {
  expectTypeOf<Store>().toExtend<Session>()
})

test("the contract's flash() value is optional, as the store's defaults to true", () => {
  expectTypeOf<Session['flash']>().toEqualTypeOf<(key: string, value?: unknown) => void>()
})
