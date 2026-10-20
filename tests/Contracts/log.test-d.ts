import type { LogManager } from '@orieljs/contracts'
import type { LogManager as LogManagerImpl } from '@orieljs/log'
import { expectTypeOf, test } from 'vitest'

test('the LogManager contract has flush(), so a script can write out the log', () => {
  expectTypeOf<LogManager['flush']>().toEqualTypeOf<() => Promise<void>>()
  expectTypeOf<LogManagerImpl>().toExtend<LogManager>()
})
