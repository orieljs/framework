import type { HttpRequest } from '@orieljs/contracts'
import type { IncomingRequest } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

interface Member {
  name: string
}

test('request.user() returns a promise of the user, or undefined for a guest', () => {
  const request = {} as HttpRequest
  expectTypeOf(request.user<Member>()).toEqualTypeOf<Promise<Member | undefined>>()
  expectTypeOf(request.user<Member>('token')).toEqualTypeOf<Promise<Member | undefined>>()
  expectTypeOf<IncomingRequest>().toExtend<HttpRequest>()
})
