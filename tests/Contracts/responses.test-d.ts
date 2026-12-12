import type { HttpResponse } from '@orieljs/contracts'
import type { HeadersInit, RedirectResponse, Redirector, ResponseFactory } from '@orieljs/contracts'
import type { HttpRedirector, HttpRedirectResponse, HttpResponseFactory } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

test("response()'s contract has view() and file()", () => {
  expectTypeOf<ResponseFactory['view']>().toEqualTypeOf<
    (name: string, data?: Record<string, unknown>, status?: number, headers?: HeadersInit) => Promise<HttpResponse>
  >()
  expectTypeOf<ResponseFactory['file']>().toEqualTypeOf<(path: string, headers?: HeadersInit) => Promise<HttpResponse>>()
})

test('the redirect contract has header()', () => {
  expectTypeOf<RedirectResponse['header']>().toEqualTypeOf<(name: string, value: string) => RedirectResponse>()
})

test("the redirector contract has guest(), refresh(), setIntendedUrl() and intended()'s status", () => {
  expectTypeOf<Redirector['guest']>().toEqualTypeOf<(path: string, status?: number) => RedirectResponse>()
  expectTypeOf<Redirector['refresh']>().toEqualTypeOf<(status?: number) => RedirectResponse>()
  expectTypeOf<Redirector['setIntendedUrl']>().toEqualTypeOf<(url: string) => void>()
  expectTypeOf<Redirector['intended']>().toEqualTypeOf<(fallback?: string, status?: number) => RedirectResponse>()
})

test('the classes are the contracts', () => {
  expectTypeOf<HttpResponseFactory>().toExtend<ResponseFactory>()
  expectTypeOf<HttpRedirectResponse>().toExtend<RedirectResponse>()
  expectTypeOf<HttpRedirector>().toExtend<Redirector>()
})
