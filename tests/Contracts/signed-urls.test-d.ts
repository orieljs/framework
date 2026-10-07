import type { HttpRequest, UrlGenerator } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('UrlGenerator signs routes and checks signatures', () => {
  expectTypeOf<UrlGenerator['signedRoute']>().toEqualTypeOf<(name: string, parameters?: unknown, expiration?: Date | number, absolute?: boolean) => string>()
  expectTypeOf<UrlGenerator['temporarySignedRoute']>().toEqualTypeOf<(name: string, expiration: Date | number, parameters?: unknown, absolute?: boolean) => string>()
  expectTypeOf<UrlGenerator['hasValidSignature']>().toEqualTypeOf<(request: HttpRequest, absolute?: boolean) => boolean>()
})
