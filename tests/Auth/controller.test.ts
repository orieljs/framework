import { Gate as GateToken, type Authenticatable } from '@orieljs/contracts'
import { Container, ContainerNotAvailableError } from '@orieljs/container'
import { AccessGate, AuthorizationError, Controller, GateResponse } from '@orieljs/auth'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createUser, resetDatabase, type User } from './support'

class Post {
  constructor(readonly userId: unknown) {}
}

class PostPolicy {
  update(user: User, post: Post) {
    return user.getAuthIdentifier() === post.userId ? GateResponse.allow() : GateResponse.deny('You do not own this post.')
  }
  delete(user: User, post: Post) {
    return user.getAuthIdentifier() === post.userId || GateResponse.denyAsNotFound()
  }
}

class PostController extends Controller {
  async update(post: Post): Promise<string> {
    await this.authorize('update', post)
    return 'updated'
  }

  async destroy(post: Post): Promise<string> {
    await this.authorize('delete', post)
    return 'deleted'
  }

  async updateAs(user: Authenticatable | undefined, post: Post): Promise<string> {
    await this.authorizeForUser(user, 'update', post)
    return 'updated'
  }

  // No async wrapper: these hand back the helpers' own promises.
  check(post: Post): Promise<void> {
    return this.authorize('update', post)
  }

  checkFor(user: Authenticatable | undefined, post: Post): Promise<void> {
    return this.authorizeForUser(user, 'update', post)
  }
}

let ann: User
let bob: User
let current: User | undefined

beforeEach(async () => {
  resetDatabase()
  ann = await createUser()
  bob = await createUser({ email: 'bob@example.com' })
  current = ann
  const container = new Container()
  container.instance(GateToken, new AccessGate(async () => current).policy(Post, PostPolicy))
  Container.setInstance(container)
})
afterEach(() => Container.setInstance(undefined))

test('authorize() passes for the signed-in owner', async () => {
  expect(await new PostController().update(new Post(ann.getKey()))).toBe('updated')
})

test("authorize() throws a 403 AuthorizationError with the policy's message", async () => {
  current = bob
  const error = await new PostController().update(new Post(ann.getKey())).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(AuthorizationError)
  expect(error).toMatchObject({ status: 403, message: 'You do not own this post.' })
})

test('authorize() keeps the status a policy chose (denyAsNotFound is a 404)', async () => {
  current = bob
  await expect(new PostController().destroy(new Post(ann.getKey()))).rejects.toMatchObject({ status: 404 })
})

test('a guest is denied', async () => {
  current = undefined
  await expect(new PostController().update(new Post(ann.getKey()))).rejects.toMatchObject({ status: 403 })
})

test('authorizeForUser() checks the given user, not the signed-in one', async () => {
  await expect(new PostController().updateAs(bob, new Post(ann.getKey()))).rejects.toBeInstanceOf(AuthorizationError)
  current = bob
  expect(await new PostController().updateAs(ann, new Post(ann.getKey()))).toBe('updated')
})

test('without a container, authorize() and authorizeForUser() reject instead of throwing', async () => {
  const controller = new PostController()
  const post = new Post(ann.getKey())
  Container.setInstance(undefined)
  // Each call hands back a promise first; a synchronous throw would fail the test here.
  const authorizing = controller.check(post)
  await expect(authorizing).rejects.toThrow(ContainerNotAvailableError)
  const authorizingFor = controller.checkFor(ann, post)
  await expect(authorizingFor).rejects.toThrow(ContainerNotAvailableError)
})
