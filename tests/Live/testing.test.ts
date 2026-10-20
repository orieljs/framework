import { HttpRequest } from '@orieljs/framework/contracts'
import { IncomingRequest } from '@orieljs/http'
import { Component, Live, TestRequestScope } from '@orieljs/live'
import { AssertionError } from 'node:assert'
import { describe, expect, test } from 'vitest'
import Counter from './fixtures/app/app/Live/Counter'
import CreatePost from './fixtures/app/app/Live/Posts/CreatePost'
import { Whereabouts } from './support/accounts'
import { Inbox } from './support/components'
import { LiveTest } from './support/LiveTest'

const t = LiveTest.boot()

test('mount, call and assert state, HTML and return values', async () => {
  const counter = await Live.test(Counter, { count: 3 })
  counter.assertSet('count', 3).assertSee('3').assertNotSet('count', 4)
  ;(await counter.call('increment', 2)).assertSet('count', 5).assertReturned(5).assertSee('5').assertDontSee('3')
  expect(counter.get('count')).toBe(5)
  expect(counter.instance()).toBeInstanceOf(Counter)
  expect(counter.html()).not.toContain('o:snapshot')
})

class GoTo extends Component {
  post(): void {
    this.redirectRoute('posts.show', { post: 5, page: 2 }, { navigate: true })
  }

  counter(): void {
    this.redirectRoute('counter')
  }

  render() {
    return '<div></div>'
  }
}

test("redirectRoute() sends the browser to a named route, with the route's parameters and the navigate option", async () => {
  const go = await Live.test(GoTo)
  ;(await go.call('post')).assertRedirect('http://localhost/posts/5?page=2')
  expect(go.effects().redirectUsingNavigate).toBe(true)
  ;(await go.call('counter')).assertRedirect('http://localhost/counter')
  expect(go.effects().redirectUsingNavigate).toBeUndefined()
})

test('set, toggle and refresh go through the update pipeline', async () => {
  const form = await Live.test(CreatePost)
  ;(await form.set('title', 'Hi')).assertSet('title', 'Hi')
  await expect(form.set('author', 'eve')).rejects.toThrow('Cannot update property [author]')
  ;(await form.refresh()).assertSet('title', 'Hi')
})

test('validation errors', async () => {
  const form = await Live.test(CreatePost)
  ;(await (await form.set('title', 'ab')).call('save')).assertHasErrors('title').assertHasErrors().assertSee('at least 3 characters')
  expect(() => form.assertHasNoErrors()).toThrow(AssertionError)
  ;(await (await form.set('title', 'Hello')).call('save')).assertHasNoErrors().assertSet('title', '')
})

test('dispatched events, listeners and redirects', async () => {
  const form = await Live.test(CreatePost)
  ;(await (await form.set('title', 'Hello')).call('save')).assertDispatched('post-created').assertDispatched('post-created', { title: 'Hello' })
  expect(() => form.assertDispatched('post-created', { title: 'Other' })).toThrow(AssertionError)
  form.assertNotDispatched('post-deleted').assertNoRedirect()
  ;(await form.call('cancel')).assertRedirect('/posts').assertRedirect()
  expect(() => form.assertRedirect('/elsewhere')).toThrow(AssertionError)

  const inbox = await Live.test(Inbox)
  ;(await inbox.dispatch('mail-received', { subject: 'Hi' })).assertSet('messages', ['Hi']).assertSeeHtml('<li>Hi</li>')
})

test('failed assertions throw AssertionError with the actual and expected values', async () => {
  const counter = await Live.test(Counter)
  try {
    counter.assertSet('count', 1)
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AssertionError)
    expect(error).toMatchObject({ actual: 0, expected: 1 })
  }
})

test('components can be named by their registered name', async () => {
  ;(await Live.test('posts.create-post')).assertSet('author', 'ann')
})

describe('the request scope', () => {
  test('Live.test() mounts and updates inside the request scope the testing package binds', async () => {
    const runs: string[] = []
    t.app.instance(TestRequestScope, async (run) => {
      runs.push('scope')
      const scope = t.app.createScope()
      scope.instance(HttpRequest, new IncomingRequest(new Request('http://localhost/profile')))
      return scope.run(run)
    })
    Whereabouts.paths = []
    const component = await Live.test(Whereabouts)
    expect(component.html()).toBe('<p>profile</p>')
    await component.call('visit')
    expect(Whereabouts.paths).toEqual(['profile'])
    expect(runs).toEqual(['scope', 'scope'])
  })

  test('without one, Live.test() runs in the current scope', async () => {
    t.app.forgetInstance(TestRequestScope)
    const component = await Live.test(Counter)
    await component.call('increment')
    component.assertSet('count', 1)
  })
})
