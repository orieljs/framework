// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow } from '../InertiaClient/conformance/browser'
import { router as coreRouter } from '@inertiajs/core'
import * as official from '@inertiajs/svelte'
import * as client from '@orieljs/inertia-client'
import * as adapter from '@orieljs/inertia-svelte'
import { afterEach, describe, expect, test } from 'vitest'

const OFFICIAL = [
  'App',
  'createForm',
  'createInertiaApp',
  'config',
  'Deferred',
  'Form',
  'http',
  'inertia',
  'InfiniteScroll',
  'Link',
  'progress',
  'resetLayoutProps',
  'router',
  'setLayoutProps',
  'useForm',
  'useFormContext',
  'useHttp',
  'usePoll',
  'usePrefetch',
  'useRemember',
  'WhenVisible',
] as const

describe('the official adapter', () => {
  test.each(OFFICIAL)('re-exports %s unchanged', (name) => {
    expect(adapter[name]).toBeDefined()
    expect(adapter[name]).toBe(official[name])
  })

  test('has one router: the @inertiajs/core singleton that @orieljs/inertia-client uses too', () => {
    expect(adapter.router).toBe(coreRouter)
    expect(client.router).toBe(coreRouter)
  })

  test('createForm is the official <Form> helper, not the inertia-client one', () => {
    expect(adapter.createForm).toBe(official.createForm)
    expect(adapter.createForm).not.toBe(client.createForm)
  })
})

describe('the inertia-client re-exports', () => {
  afterEach(() => {
    client.defineRoutes({})
    browserWindow.history.replaceState(null, '', '/')
  })

  test('route, hasRoute, currentRoute and isCurrentRoute read the route table', () => {
    client.defineRoutes({
      'posts.index': { uri: 'posts', methods: ['GET', 'HEAD'] },
      'posts.show': { uri: 'posts/{post}', methods: ['GET', 'HEAD'] },
    })
    browserWindow.history.replaceState(null, '', '/posts/7')
    expect(adapter.route('posts.show', { id: 7 })).toBe('/posts/7')
    expect(adapter.route('posts.index', { page: 2 })).toBe('/posts?page=2')
    expect(adapter.hasRoute('posts.show')).toBe(true)
    expect(adapter.hasRoute('posts.edit')).toBe(false)
    expect(adapter.currentRoute()).toBe('posts.show')
    expect(adapter.isCurrentRoute('posts.*')).toBe(true)
  })

  test('an unknown route throws a RouteError', () => {
    expect(() => adapter.route('missing')).toThrow(adapter.RouteError)
    expect(adapter.RouteError).toBe(client.RouteError)
  })
})
