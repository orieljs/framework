import { request } from '@orieljs/http'
import type { Stringable } from '@orieljs/support'
import { expectTypeOf, test } from 'vitest'

test('request().string() and request().str() are typed as Stringable', () => {
  expectTypeOf(request().string('q')).toEqualTypeOf<Stringable>()
  expectTypeOf(request().str('q', 'all')).toEqualTypeOf<Stringable>()
  expectTypeOf(request().string('q').trim().toString()).toEqualTypeOf<string>()
})
