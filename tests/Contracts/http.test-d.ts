import type { ControllerAction, HttpRequest, InvokableClass, Middleware, MiddlewareConfigurator, Next, Router, RouteAction } from '@orieljs/contracts'
import type { MiddlewareConfiguration } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

class PostController {
  index() { return 'ok' }
  show(_id: string) { return 'ok' }
  private helper = 1
}

test('controller actions only accept method names', () => {
  expectTypeOf<readonly [typeof PostController, 'index']>().toMatchTypeOf<ControllerAction<PostController>>()
  // @ts-expect-error: misspelled method
  const bad: ControllerAction<PostController> = [PostController, 'indx']
  void bad
})

test('router accepts closures and controller tuples', () => {
  const router = {} as Router
  expectTypeOf(router.get).toBeCallableWith('/', () => 'hi')

  // Test closure path works
  const closure: RouteAction = () => 'hi'
  router.get('/', closure)

  // Test controller action path works
  const action: ControllerAction<PostController> = [PostController, 'index'] as const
  router.get('/posts', action)
})

test('middleware shape', () => {
  expectTypeOf<Parameters<Middleware['handle']>[0]>().toEqualTypeOf<HttpRequest>()
  expectTypeOf<Parameters<Middleware['handle']>[1]>().toEqualTypeOf<Next>()
})

test('router accepts invokable classes (single-action controllers, full-page Live components)', () => {
  class ShowPost {
    __invoke(_post: string) { return 'ok' }
  }
  const router = {} as Router
  expectTypeOf(router.get).toBeCallableWith('/posts/{post}', ShowPost)
  expectTypeOf(router.post).toBeCallableWith('/posts', ShowPost)
  expectTypeOf(router.match).toBeCallableWith(['GET', 'POST'], '/posts', ShowPost)
  expectTypeOf(ShowPost).toExtend<InvokableClass>()
  expectTypeOf(ShowPost).toExtend<RouteAction>()
  // A class without __invoke is not an action.
  expectTypeOf(PostController).not.toExtend<InvokableClass>()
})

test('withMiddleware() sets where guests and signed-in users are sent', () => {
  type Target = string | ((request: HttpRequest) => string)
  expectTypeOf<MiddlewareConfigurator['redirectGuestsTo']>().toEqualTypeOf<(url: Target) => MiddlewareConfigurator>()
  expectTypeOf<MiddlewareConfigurator['redirectUsersTo']>().toEqualTypeOf<(url: Target) => MiddlewareConfigurator>()
  expectTypeOf<MiddlewareConfiguration>().toExtend<MiddlewareConfigurator>()
})
