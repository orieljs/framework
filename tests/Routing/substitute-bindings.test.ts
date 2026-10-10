import { CurrentRoute, RouteModelResolver, type Class } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { BaseRouter, RouteModelNotFoundError } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { makeRouterApp, send } from './support'

afterEach(() => Container.setInstance(undefined))

class Post {
  constructor(readonly id: string, readonly slug: string) {}
}
class Author {
  constructor(readonly id: string) {}
}

const posts = [new Post('1', 'hello'), new Post('2', 'world')]
const authors = [new Author('7')]

/** Stands in for the Database component's resolver: {post} → Post by name, Route.model() by class. */
function fakeResolver(calls: unknown[] = []): RouteModelResolver {
  const find = (model: Class<unknown>, value: string, field = 'id') =>
    (model === Post ? posts : authors).find((row) => String((row as unknown as Record<string, unknown>)[field]) === value) ?? null
  return {
    resolve: async (parameter, value, field) => {
      calls.push(['resolve', parameter, value, field])
      return parameter === 'post' ? find(Post, value, field) : undefined
    },
    resolveExplicit: async (model, value, field) => {
      calls.push(['explicit', model.name, value, field])
      return find(model, value, field)
    },
  }
}

function route(router: BaseRouter, name: string) {
  const found = router.getByName(name)
  if (found === undefined) throw new Error(`no route ${name}`)
  return found
}

describe('BaseRouter.substituteBindings()', () => {
  test('binds in URI order: Route.bind, then Route.model, then implicit; other values stay strings', async () => {
    const { app, router } = await makeRouterApp()
    const calls: unknown[] = []
    app.instance(RouteModelResolver, fakeResolver(calls))
    router.bind('tab', (value) => `tab:${value}`)
    router.model('author', Author)
    router.get('/authors/{author}/posts/{post}/{tab}/{page}', () => 'x').name('nested')
    const bound = await router.substituteBindings(route(router, 'nested'), { author: '7', post: '2', tab: 'info', page: '3' }, app)
    expect(bound).toEqual({ author: authors[0], post: posts[1], tab: 'tab:info', page: '3' })
    expect(calls).toEqual([['explicit', 'Author', '7', undefined], ['resolve', 'post', '2', undefined], ['resolve', 'page', '3', undefined]])
  })

  test('{post:slug} binds by column, and a missing row is a 404 RouteModelNotFoundError', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    router.get('/blog/{post:slug}', () => 'x').name('blog')
    expect(await router.substituteBindings(route(router, 'blog'), { post: 'hello' }, app)).toEqual({ post: posts[0] })
    const error = (await router.substituteBindings(route(router, 'blog'), { post: 'gone' }, app).catch((e: unknown) => e)) as RouteModelNotFoundError
    expect(error).toBeInstanceOf(RouteModelNotFoundError)
    expect([error.status, error.model, error.ids]).toEqual([404, 'Post', ['gone']])
  })

  test('missing optional parameters stay undefined; without a resolver every value stays a string', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}/{tab?}', () => 'x').name('optional')
    expect(await router.substituteBindings(route(router, 'optional'), { post: '2', tab: undefined }, app)).toEqual({ post: '2', tab: undefined })
  })

  test('the resolver comes from the container passed in (the request scope)', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}', () => 'x').name('show')
    const scope = app.createScope()
    scope.instance(RouteModelResolver, fakeResolver())
    expect(await router.substituteBindings(route(router, 'show'), { post: '1' }, scope)).toEqual({ post: posts[0] })
    expect(await router.substituteBindings(route(router, 'show'), { post: '1' }, app)).toEqual({ post: '1' })
  })

  test('gives the parameters a dispatched request binds', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    router.bind('tab', (value) => value.toUpperCase())
    let dispatched: Record<string, unknown> = {}
    router
      .get('/posts/{post}/{tab}', () => {
        dispatched = { ...inject(CurrentRoute).parameters }
        return 'ok'
      })
      .name('tabbed')
    expect(await (await send(app, router, 'GET', '/posts/2/info')).text()).toBe('ok')
    expect(await router.substituteBindings(route(router, 'tabbed'), { post: '2', tab: 'info' }, app)).toEqual(dispatched)
  })
})
