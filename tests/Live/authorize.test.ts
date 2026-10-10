import { Gate, ModelRegistry, Route } from '@orieljs/framework'
import { ConfigRepository } from '@orieljs/framework/contracts'
import { beforeEach, describe, expect, test } from 'vitest'
import { testUser, withoutUserTable, type TestUser } from './support/accounts'
import { createPosts, Dashboard, EditPost, Post, resetSeen, seen } from './support/admin'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

const t = LiveTest.boot()

interface Member extends TestUser {
  id: number
  admin: boolean
}

/** A signed-in user with its own id; `admin` is what Gate 'admin' checks. */
function member(name: string, id: number, admin = false): Member {
  const user = testUser(name) as Member
  user.id = id
  user.admin = admin
  user.getAuthIdentifier = () => user.id
  return user
}

beforeEach(() => {
  resetSeen()
  withoutUserTable(t.app)
  Gate.define('admin', (user) => (user as Member).admin)
  Gate.define('update-post', (user, post) => post instanceof Post && post.user_id === (user as Member).id)
  Route.middleware(['auth', 'can:admin'])
    .prefix('admin')
    .group(() => {
      Route.get('/', Dashboard).name('admin.dashboard')
    })
  Route.get('/posts/{post}/edit', EditPost).middleware('auth', 'can:update-post,post').name('posts.edit')
})

async function page(uri: string) {
  const response = await t.get(uri)
  response.assertOk()
  return snapshotOf(response.content)
}

describe("an update re-checks the page route's can: middleware", () => {
  test("a non-admin's action on an /admin component gets 403, before the component hydrates", async () => {
    t.actingAs(member('Admin', 1, true))
    const snapshot = await page('/admin')
    resetSeen()
    t.actingAs(member('Mallory', 2))
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertStatus(403)
    expect(seen).toEqual({ hooks: [], actions: [], routes: [] })
  })

  test('an admin whose rights were revoked since the page rendered gets 403', async () => {
    const admin = member('Admin', 1, true)
    t.actingAs(admin)
    const snapshot = await page('/admin')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertOk()
    admin.admin = false
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertStatus(403)
    expect(seen.actions).toEqual(['publish:Admin'])
  })

  test("the action runs under the update's own route, not the page route", async () => {
    t.actingAs(member('Admin', 1, true))
    const snapshot = await page('/admin')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertOk()
    expect(seen.routes).toEqual([{ name: 'live.update', parameters: {} }])
  })

  test('can:update-post,post gets the post bound from the page path, as the page request did', async () => {
    t.app.make(ModelRegistry).register(Post)
    const [post] = await createPosts(1, 1)
    t.actingAs(member('Ann', 1))
    const snapshot = await page(`/posts/${post!.id}/edit`)
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'rename' }] })).assertOk()
    expect(seen.routes).toEqual([{ name: 'live.update', parameters: {} }])
    t.actingAs(member('Bob', 2))
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'rename' }] })).assertStatus(403)
    expect(seen.actions).toEqual(['rename'])
  })

  test('a post deleted since the page rendered answers 404, before the component hydrates', async () => {
    t.app.make(ModelRegistry).register(Post)
    const [post] = await createPosts(1, 1)
    t.actingAs(member('Ann', 1))
    const snapshot = await page(`/posts/${post!.id}/edit`)
    await post!.delete()
    resetSeen()
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'rename' }] })).assertNotFound()
    expect(seen).toEqual({ hooks: [], actions: [], routes: [] })
  })

  test('Route.bind() binders run for every update, after auth: a signed-out tab gets 401 and no lookup', async () => {
    const lookups: string[] = []
    Route.bind('draft', (value) => {
      lookups.push(value)
      return { id: Number(value), user_id: 1 }
    })
    Gate.define('edit-draft', (user, draft) => (draft as { user_id: number }).user_id === (user as Member).id)
    Route.get('/drafts/{draft}', Dashboard).middleware('can:edit-draft,draft', 'auth')
    t.actingAs(member('Ann', 1))
    const snapshot = await page('/drafts/4')
    expect(lookups).toEqual(['4'])
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertOk()
    expect(lookups).toEqual(['4', '4'])
    // Each component of a request is checked on its own.
    ;(await postUpdate(t, { snapshot, calls: [{ method: '$refresh' }] }, { snapshot, calls: [{ method: 'publish' }] })).assertOk()
    expect(lookups).toEqual(['4', '4', '4', '4'])
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'logout' }] })).assertOk()
    lookups.length = 0
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertStatus(401)
    expect(lookups).toEqual([])
  })

  test('auth runs before verified, as in Routing: a signed-out tab on a `verified, auth` page gets 401, not 403', async () => {
    Route.get('/reports', Dashboard).middleware('verified', 'auth')
    t.actingAs(member('Ann', 1))
    const snapshot = await page('/reports')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'logout' }] })).assertOk()
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertStatus(401)
  })

  test('live.persistent_middleware without can leaves the ability unchecked', async () => {
    t.app.make(ConfigRepository).set('live.persistent_middleware', ['auth'])
    const admin = member('Admin', 1, true)
    t.actingAs(admin)
    const snapshot = await page('/admin')
    admin.admin = false
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'publish' }] })).assertOk()
  })
})
