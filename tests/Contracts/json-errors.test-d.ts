import type { ExceptionsConfigurator, HttpRequest } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('ExceptionsConfigurator.shouldRenderJsonWhen() decides JSON errors per request', () => {
  expectTypeOf<ExceptionsConfigurator['shouldRenderJsonWhen']>().parameters.toEqualTypeOf<[(request: HttpRequest, error: unknown) => boolean]>()
  expectTypeOf<ReturnType<ExceptionsConfigurator['shouldRenderJsonWhen']>>().toEqualTypeOf<ExceptionsConfigurator>()
})

test('HttpRequest.content() is the raw body', () => {
  expectTypeOf<HttpRequest['content']>().toEqualTypeOf<() => string>()
})
