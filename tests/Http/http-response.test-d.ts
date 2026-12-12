import type { Application, HttpKernel, HttpRequest, HttpResponse, Middleware, Next, RequestSource, ResponseFactory, Router } from '@orieljs/contracts'
import { HttpResponse as HttpResponseClass } from '@orieljs/support'
import { expectTypeOf, test } from 'vitest'

test('next() gives an HttpResponse, and a middleware may answer with it or with a web Response', () => {
  expectTypeOf<ReturnType<Next>>().toEqualTypeOf<Promise<HttpResponse>>()

  class PassesOn implements Middleware {
    handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
      return next(request)
    }
  }
  class AnswersWeb implements Middleware {
    async handle(): Promise<HttpResponse | Response> {
      return new Response('web')
    }
  }
  // A middleware written before HttpResponse still type-checks: an HttpResponse has every member of a web Response.
  class StillTypedWeb implements Middleware {
    handle(request: HttpRequest, next: Next): Promise<Response> {
      return next(request)
    }
  }
  expectTypeOf(PassesOn).toBeConstructibleWith()
  expectTypeOf(AnswersWeb).toBeConstructibleWith()
  expectTypeOf(StillTypedWeb).toBeConstructibleWith()
})

test('an HttpResponse reads as a web Response for TypeScript', () => {
  expectTypeOf<HttpResponse>().toMatchTypeOf<Response>()
})

test('terminate() gets the HttpResponse', () => {
  expectTypeOf<Parameters<NonNullable<Middleware['terminate']>>[1]>().toEqualTypeOf<HttpResponse>()
})

test("Support's class is the contract's HttpResponse", () => {
  expectTypeOf<HttpResponseClass>().toMatchTypeOf<HttpResponse>()
})

test('the kernel and the app take a request source as well as a web Request', () => {
  expectTypeOf<HttpKernel['handle']>().toEqualTypeOf<(request: Request) => Promise<Response>>()
  expectTypeOf<NonNullable<HttpKernel['handleSource']>>().toEqualTypeOf<(source: RequestSource) => Promise<HttpResponse>>()
  // A kernel written before handleSource() existed is still one.
  expectTypeOf<{ handle(request: Request): Promise<Response> }>().toExtend<HttpKernel>()
  expectTypeOf<Application['handle']>().toEqualTypeOf<(request: Request) => Promise<Response>>()
  expectTypeOf<Application['handleSource']>().toEqualTypeOf<(source: RequestSource) => Promise<HttpResponse>>()
  expectTypeOf<HttpRequest['source']>().toEqualTypeOf<RequestSource>()
  expectTypeOf<HttpRequest['raw']>().toEqualTypeOf<Request>()
})

test('the response factory and the router answer with HttpResponse', () => {
  expectTypeOf<ReturnType<ResponseFactory['make']>>().toEqualTypeOf<HttpResponse>()
  expectTypeOf<ReturnType<ResponseFactory['json']>>().toEqualTypeOf<HttpResponse>()
  expectTypeOf<ReturnType<ResponseFactory['view']>>().toEqualTypeOf<Promise<HttpResponse>>()
  expectTypeOf<ReturnType<Router['dispatch']>>().toEqualTypeOf<Promise<HttpResponse>>()
})
