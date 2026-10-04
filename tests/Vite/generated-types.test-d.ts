import { route, type ErrorBags, type Errors, type PageProps, type RouteName } from '@orieljs/inertia-client'
import { expectTypeOf, test } from 'vitest'
// The committed generated files of the fixture app: they augment @orieljs/inertia-client for this program.
import './fixtures/app/resources/js/oriel/routes'
import type {} from './fixtures/app/resources/js/oriel/pages'

test('page props come from the controller return types', () => {
  type Index = PageProps<'Posts/Index'>
  expectTypeOf<Index['posts']['data'][number]>().toEqualTypeOf<{ id: number; title: string; published_at: string | null }>()
  expectTypeOf<Index['posts']['total']>().toEqualTypeOf<number>()
  expectTypeOf<Index['filters']>().toEqualTypeOf<{ search: string }>()
  expectTypeOf<Index['stats']>().toEqualTypeOf<{ views: number } | undefined>()
  expectTypeOf<Index['tab']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<PageProps<'Posts/Show'>['publishedAt']>().toEqualTypeOf<string>()
  expectTypeOf<PageProps<'Posts/Show'>['post']['title']>().toEqualTypeOf<string>()
  expectTypeOf<PageProps<'Dashboard'>['recent']>().toEqualTypeOf<Array<{ id: number; at: string }>>()
})

test('closures in route files get their printed props', () => {
  expectTypeOf<PageProps<'Welcome'>['canLogin']>().toEqualTypeOf<boolean>()
  expectTypeOf<PageProps<'Welcome'>['meta']>().toEqualTypeOf<{ at: string }>()
  expectTypeOf<PageProps<'Odd'>['post']>().toBeUnknown()
})

test('every page has the shared props and the errors', () => {
  expectTypeOf<PageProps<'Dashboard'>['auth']>().toEqualTypeOf<{ user: { id: number; name: string } | null }>()
  expectTypeOf<PageProps<'Dashboard'>['errors']>().toEqualTypeOf<Errors & ErrorBags>()
})

test('route names and parameters are typed', () => {
  // live.update: the Live update endpoint every app registers (LiveServiceProvider is a default provider).
  expectTypeOf<RouteName>().toEqualTypeOf<'home' | 'live.update' | 'posts.index' | 'posts.show'>()
  expectTypeOf(route('posts.show', { post: 1 })).toBeString()
  expectTypeOf(route('posts.show', { post: 1, tab: 'comments', page: 2 })).toBeString()
  expectTypeOf(route('posts.index')).toBeString()
  // @ts-expect-error: posts.show needs its post parameter
  route('posts.show')
  // @ts-expect-error: not a route name
  route('posts.missing')
})
