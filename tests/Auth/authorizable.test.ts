import { Gate as GateToken } from '@orieljs/contracts'
import { Container, ContainerNotAvailableError } from '@orieljs/container'
import { AccessGate, Authorizable, AuthenticatableModel, GateResponse } from '@orieljs/auth'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { FakeModel, resetDatabase } from './support'

class Member extends Authorizable(AuthenticatableModel(FakeModel)) {
  static override table = 'members'
}

class Post {
  constructor(readonly userId: unknown) {}
}

class PostPolicy {
  update(user: Member, post: Post) {
    return user.getAuthIdentifier() === post.userId
  }
  delete(user: Member, post: Post) {
    return user.getAuthIdentifier() === post.userId ? GateResponse.allow() : GateResponse.denyAsNotFound()
  }
}

let gate: AccessGate
let ann: Member
let bob: Member
let admin: Member

beforeEach(async () => {
  resetDatabase()
  ann = await Member.create({ name: 'Ann', email: 'ann@example.com' })
  bob = await Member.create({ name: 'Bob', email: 'bob@example.com' })
  admin = await Member.create({ name: 'Ada', email: 'ada@example.com', is_admin: true })
  // The signed-in user is a guest: can() must ask about its own user, never the current one.
  gate = new AccessGate(async () => undefined)
    .policy(Post, PostPolicy)
    .define('publish', (user) => (user as Member).getAttribute('email') === 'ann@example.com')
    .define('comment', () => true)
  const container = new Container()
  container.instance(GateToken, gate)
  Container.setInstance(container)
})
afterEach(() => Container.setInstance(undefined))

test('can() and cannot() ask the gate about this user, through its policy', async () => {
  const post = new Post(ann.getKey())
  expect(await ann.can('update', post)).toBe(true)
  expect(await bob.can('update', post)).toBe(false)
  expect(await bob.cannot('update', post)).toBe(true)
  expect(await bob.cant('update', post)).toBe(true)
  expect(await ann.cannot('update', post)).toBe(false)
})

test('can() with a list needs every ability; canAny() needs one', async () => {
  expect(await ann.can(['publish', 'comment'])).toBe(true)
  expect(await bob.can(['publish', 'comment'])).toBe(false)
  expect(await bob.canAny(['publish', 'comment'])).toBe(true)
  expect(await bob.canAny(['publish'])).toBe(false)
  expect(await bob.canAny('comment')).toBe(true)
})

test('a denied response (denyAsNotFound) is just false, and unknown abilities are denied', async () => {
  expect(await bob.can('delete', new Post(ann.getKey()))).toBe(false)
  expect(await ann.can('archive')).toBe(false)
})

test('Gate.before() decides first: an admin can update any post', async () => {
  gate.before((user) => ((user as Member | undefined)?.getAttribute('is_admin') === true ? true : undefined))
  expect(await admin.can('update', new Post(ann.getKey()))).toBe(true)
  expect(await bob.can('update', new Post(ann.getKey()))).toBe(false)
})

test('without a container, every check rejects instead of throwing', async () => {
  Container.setInstance(undefined)
  // Each call hands back a promise first; a synchronous throw would fail the test here.
  const any = bob.canAny(['publish', 'comment'])
  await expect(any).rejects.toThrow(ContainerNotAvailableError)
  const can = bob.can('comment')
  await expect(can).rejects.toThrow(ContainerNotAvailableError)
  const cant = bob.cant('comment')
  await expect(cant).rejects.toThrow(ContainerNotAvailableError)
  const cannot = bob.cannot('comment')
  await expect(cannot).rejects.toThrow(ContainerNotAvailableError)
})
