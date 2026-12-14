import { type HttpRequest, type HttpResponse, type Middleware, type Next, type RedirectResponse, type Redirector } from '@orieljs/contracts'
import { redirect } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

test("a redirect's toResponse() gives an HttpResponse, with or without the request", () => {
  expectTypeOf(redirect('/home').toResponse()).toEqualTypeOf<HttpResponse>()
  expectTypeOf(redirect().route('home').toResponse({} as HttpRequest)).toEqualTypeOf<HttpResponse>()
  expectTypeOf<ReturnType<ReturnType<Redirector['back']>['toResponse']>>().toEqualTypeOf<HttpResponse>()
  expectTypeOf<ReturnType<RedirectResponse['toResponse']>>().toEqualTypeOf<HttpResponse>()
})

test('a middleware may return it under each type a handle() is written with', () => {
  class Now implements Middleware {
    async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
      return request.input('token') ? next(request) : redirect('/home').toResponse(request)
    }
  }
  class Either implements Middleware {
    async handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
      return request.input('token') ? next(request) : redirect('/home').toResponse(request)
    }
  }
  class Web implements Middleware {
    async handle(request: HttpRequest, next: Next): Promise<Response> {
      return request.input('token') ? next(request) : redirect('/home').toResponse(request)
    }
  }
  expectTypeOf<Now>().toExtend<Middleware>()
  expectTypeOf<Either>().toExtend<Middleware>()
  expectTypeOf<Web>().toExtend<Middleware>()
})
