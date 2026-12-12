import { HttpResponse } from '@orieljs/support'
import { AuthFactory, ClassRegistry, Gate as GateToken, HttpRequest, type Authenticatable, type Guard } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { AccessGate, AuthorizationError, Authorize, GateResponse, allowGuests } from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest } from '../Cookie/support'
import { User, createUser, resetDatabase } from './support'

class Post {
  constructor(readonly userId: number, readonly published = false) {}
}
class DraftPost extends Post {}
class Comment {}

class PostPolicy {
  static allowGuests = ['view']
  view(user: User | undefined, post: Post) {
    return post.published || user?.getAuthIdentifier() === post.userId
  }
  update(user: User, post: Post) {
    return user.getAuthIdentifier() === post.userId ? GateResponse.allow() : GateResponse.deny('You do not own this post.')
  }
  viewAny() {
    return true
  }
  create(user: User) {
    return user.getAttribute('role') === 'writer'
  }
  delete() {
    return GateResponse.denyAsNotFound()
  }
}

let ann: User
let bob: User
beforeEach(async () => {
  resetDatabase()
  ann = await createUser()
  bob = await createUser({ email: 'bob@example.com', role: 'writer' })
})
afterEach(() => Container.setInstance(undefined))

const gateFor = (user: Authenticatable | undefined) => new AccessGate(async () => user)

describe('abilities', () => {
  test('define() + allows()/denies(); unknown abilities are denied; has()', async () => {
    const gate = gateFor(ann).define('edit-settings', (user) => user?.getAuthIdentifier() === 1)
    expect(await gate.allows('edit-settings')).toBe(true)
    expect(await gate.forUser(bob).denies('edit-settings')).toBe(true)
    expect(await gate.allows('unknown')).toBe(false)
    expect(gate.has('edit-settings')).toBe(true)
    expect(gate.has('edit-settings', 'unknown')).toBe(false)
  })

  test('guests are denied without calling the callback, unless it opts in with allowGuests()', async () => {
    let called = false
    const gate = gateFor(undefined)
      .define('members', () => ((called = true), true))
      .define('public', allowGuests((user) => user === undefined))
    expect(await gate.allows('members')).toBe(false)
    expect(called).toBe(false)
    expect(await gate.allows('public')).toBe(true)
  })

  test('arguments are passed to the callback; [Class, method] callbacks are supported', async () => {
    class Checks {
      publish(user: User, post: Post) {
        return user.getAuthIdentifier() === post.userId
      }
    }
    const gate = gateFor(ann).define('publish', [Checks, 'publish']).define('edit', (user, post) => (post as Post).userId === user?.getAuthIdentifier())
    expect(await gate.allows('publish', new Post(1))).toBe(true)
    expect(await gate.allows('edit', new Post(2))).toBe(false)
  })

  test('a [Class, method] ability whose method does not exist denies instead of crashing', async () => {
    class Checks {
      publish(user: User, post: Post) {
        return user.getAuthIdentifier() === post.userId
      }
    }
    const gate = gateFor(ann).define('vanished', [Checks, 'missing'])
    await expect(gate.allows('vanished', new Post(1))).resolves.toBe(false)
    await expect(gate.denies('vanished', new Post(1))).resolves.toBe(true)
  })

  test('check() needs every ability, any() one of them, none() none of them', async () => {
    const gate = gateFor(ann).define('a', () => true).define('b', () => false)
    expect(await gate.check(['a', 'b'])).toBe(false)
    expect(await gate.check('a')).toBe(true)
    expect(await gate.any(['a', 'b'])).toBe(true)
    expect(await gate.none(['b'])).toBe(true)
  })
})

describe('before and after', () => {
  test('a before callback returning a boolean decides; undefined falls through', async () => {
    const gate = gateFor(ann).define('delete', () => false)
    gate.before((user) => (user?.getAuthIdentifier() === 1 ? true : undefined))
    expect(await gate.allows('delete')).toBe(true)
    expect(await gate.forUser(bob).allows('delete')).toBe(false)
    gate.before(() => false)
    expect(await gate.forUser(bob).allows('delete')).toBe(false)
  })

  test('before callbacks see guests; after callbacks only fill an undecided result', async () => {
    const seen: unknown[] = []
    const gate = gateFor(undefined)
    gate.before((user, ability) => void seen.push([user, ability]))
    gate.define('decided', allowGuests(() => false))
    gate.after((_user, _ability, result) => (result === undefined ? true : !result))
    expect(await gate.allows('undecided')).toBe(true)
    expect(await gate.allows('decided')).toBe(false)
    expect(seen).toEqual([[undefined, 'undecided'], [undefined, 'decided']])
  })
})

describe('policies', () => {
  test('policy methods are the camel-cased ability, found from a model instance or a subclass', async () => {
    const gate = gateFor(ann).policy(Post, PostPolicy)
    expect(await gate.allows('update', new Post(1))).toBe(true)
    expect(await gate.allows('update', new DraftPost(1))).toBe(true)
    expect(await gate.allows('view-any', new Post(2))).toBe(true)
    expect(gate.getPolicyFor(new Post(1))).toBe(PostPolicy)
    expect(gate.getPolicyFor(Comment)).toBeUndefined()
  })

  test('a class or a model name as the first argument selects the policy and is not passed on', async () => {
    const gate = gateFor(bob).policy(Post, PostPolicy)
    expect(await gate.allows('create', Post)).toBe(true)
    expect(await gate.allows('create', 'Post')).toBe(true)
    expect(await gate.forUser(ann).allows('create', 'App\\Models\\Post')).toBe(false)
  })

  test('guests reach only the methods the policy allows', async () => {
    const gate = gateFor(undefined).policy(Post, PostPolicy)
    expect(await gate.allows('view', new Post(1, true))).toBe(true)
    expect(await gate.allows('view', new Post(1, false))).toBe(false)
    expect(await gate.allows('view-any', new Post(1))).toBe(false)
  })

  test('a policy before() decides first; a missing method falls back to a defined ability', async () => {
    class AdminPolicy extends PostPolicy {
      before(user: User) {
        return user.getAttribute('role') === 'writer' ? true : undefined
      }
    }
    const gate = gateFor(bob).policy(Post, AdminPolicy).define('archive', () => false)
    expect(await gate.allows('update', new Post(1))).toBe(true)
    expect(await gate.forUser(ann).allows('update', new Post(2))).toBe(false)
    expect(await gate.forUser(ann).allows('archive', new Post(1))).toBe(false)
  })

  test('discovered policies match by class name or ClassRegistry name; explicit policies win', async () => {
    class OtherPolicy {
      update() {
        return false
      }
    }
    const gate = gateFor(ann).discoveredPolicy('Post', PostPolicy)
    expect(await gate.allows('update', new Post(1))).toBe(true)
    gate.policy(Post, OtherPolicy)
    expect(await gate.allows('update', new Post(1))).toBe(false)

    const app = new Application('/tmp/oriel-gate-test')
    class Renamed {}
    app.make(ClassRegistry).register(Renamed, 'App.Models.Article')
    const registry = gateFor(ann).discoveredPolicy('Article', PostPolicy)
    expect(app.run(() => registry.getPolicyFor(new Renamed()))).toBe(PostPolicy)
  })

  test('policies are built through the current container, so inject() works in them', async () => {
    class InjectingPolicy {
      readonly allowed = inject(GateToken) !== undefined
      update() {
        return this.allowed
      }
    }
    const container = new Container()
    const gate = gateFor(ann).policy(Post, InjectingPolicy)
    container.instance(GateToken, gate)
    // inject() alone can't tell "new cls()" apart from "container.make(cls)": inject() reads the current
    // scope's container either way. So bind the policy class itself: only container.make(InjectingPolicy)
    // honors this binding (a plain `new InjectingPolicy()` bypasses the container entirely and would still
    // see `allowed === true` via inject(), giving the wrong answer below).
    container.bind(InjectingPolicy, () => ({ allowed: true, update: () => false }))
    expect(await container.run(() => gate.allows('update', new Post(1)))).toBe(false)
  })
})

describe('responses and authorize()', () => {
  test('authorize() throws a 403 AuthorizationError with the policy message; inspect() exposes it', async () => {
    const gate = gateFor(ann).policy(Post, PostPolicy)
    await expect(gate.authorize('update', new Post(1))).resolves.toBeUndefined()
    const error = await gate.authorize('update', new Post(2)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AuthorizationError)
    expect(error).toMatchObject({ kind: 'Authorization', status: 403, message: 'You do not own this post.' })
    const response = await gate.inspect('update', new Post(2))
    expect(response.denied()).toBe(true)
    expect(response.message()).toBe('You do not own this post.')
    await expect(gate.authorize('unknown')).rejects.toThrow('This action is unauthorized.')
  })

  test('denyAsNotFound() and denyWithStatus() choose the status', async () => {
    const gate = gateFor(ann).policy(Post, PostPolicy).define('teapot', () => GateResponse.denyWithStatus(418, 'No.', 'tea'))
    await expect(gate.authorize('delete', new Post(1))).rejects.toMatchObject({ status: 404 })
    await expect(gate.authorize('teapot')).rejects.toMatchObject({ status: 418, message: 'No.', code: 'tea' })
    expect(GateResponse.allow('ok').authorize().allowed()).toBe(true)
  })
})

describe('the default user resolver', () => {
  test('uses the current scope\'s default guard, and treats a missing AuthFactory as a guest', async () => {
    const container = new Container()
    const scope = container.createScope()
    let user: Authenticatable | undefined = ann
    container.instance(AuthFactory, { guard: () => ({ user: async () => user }) as unknown as Guard } as unknown as AuthFactory)
    const gate = new AccessGate().define('member', (u) => u !== undefined)
    expect(await scope.run(() => gate.allows('member'))).toBe(true)
    user = undefined
    expect(await scope.run(() => gate.allows('member'))).toBe(false)
    expect(await new Container().run(() => gate.allows('member'))).toBe(false)
  })
})

describe('the can middleware (Authorize)', () => {
  function run(gate: AccessGate, route: Record<string, unknown>, ability: string, ...models: string[]) {
    const container = new Container()
    container.instance(GateToken, gate)
    const scope = container.createScope()
    const request = fakeRequest({ route })
    scope.instance(HttpRequest, request)
    return scope.run(() => scope.make(Authorize).handle(request, async () => new HttpResponse('allowed'), ability, ...models))
  }

  test('passes the bound route model to the policy', async () => {
    const gate = gateFor(ann).policy(Post, PostPolicy)
    expect(await (await run(gate, { post: new Post(1) }, 'update', 'post')).text()).toBe('allowed')
    await expect(run(gate, { post: new Post(2) }, 'update', 'post')).rejects.toBeInstanceOf(AuthorizationError)
  })

  test('a name that is not a route parameter selects the policy by model name; quoted values are literals', async () => {
    const gate = gateFor(bob).policy(Post, PostPolicy).define('tag', (_user, value) => value === 'news')
    expect(await (await run(gate, {}, 'create', 'Post')).text()).toBe('allowed')
    expect(await (await run(gate, {}, 'tag', "'news'")).text()).toBe('allowed')
    await expect(run(gate.forUser(ann), {}, 'create', 'Post')).rejects.toMatchObject({ status: 403 })
  })
})
