import { Controller } from '@orieljs/auth'
import type { ActionMethods, ControllerAction, Router } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

class PostController extends Controller {
  async show(): Promise<string> {
    await this.authorize('view')
    return 'post'
  }
}

test('a public method is a route action', () => {
  const show: ControllerAction<PostController> = [PostController, 'show']
  void show
  expectTypeOf<ActionMethods<PostController>>().toEqualTypeOf<'show'>()
})

test('authorize() and authorizeForUser() are protected, so they never become route actions', () => {
  // @ts-expect-error: authorize is protected, so ActionMethods leaves it out
  const authorize: ControllerAction<PostController> = [PostController, 'authorize']
  // @ts-expect-error: authorizeForUser is protected too
  const authorizeForUser: ControllerAction<PostController> = [PostController, 'authorizeForUser']
  void authorize
  void authorizeForUser

  const router = {} as Router
  // @ts-expect-error: the router's verbs take the same ControllerAction
  router.get('/posts/{post}', [PostController, 'authorize'])
  // @ts-expect-error: and refuse authorizeForUser as well
  router.post('/posts/{post}', [PostController, 'authorizeForUser'])
})

test('authorize() and authorizeForUser() are not callable from outside the controller', () => {
  // @ts-expect-error: authorize is protected
  void new PostController().authorize('view')
  // @ts-expect-error: authorizeForUser is protected
  void new PostController().authorizeForUser(undefined, 'view')
})
