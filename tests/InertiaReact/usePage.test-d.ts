import {
  route,
  usePage,
  type ErrorBags,
  type Errors,
  type LinkProps,
  type PageName,
  type PageProps,
  type Pages,
  type RouteList,
  type RouteName,
  type SharedProps,
  type TypedPage,
} from '@orieljs/inertia-react'
import type * as Client from '@orieljs/inertia-client'
import { expectTypeOf, test } from 'vitest'

test('usePage<N>() returns the typed page N: its props, the shared props and the errors', () => {
  expectTypeOf(usePage<'Conformance/Home'>).returns.toEqualTypeOf<TypedPage<'Conformance/Home'>>()
  expectTypeOf<TypedPage<'Conformance/Home'>['component']>().toEqualTypeOf<'Conformance/Home'>()
  expectTypeOf<TypedPage<'Conformance/Home'>['props']>().toEqualTypeOf<{
    auth: { user: { name: string } }
    counter: number
    stable: string
    errors: Errors & ErrorBags
  }>()
  expectTypeOf<TypedPage<'Conformance/Home'>['flash']>().toEqualTypeOf<Record<string, unknown>>()
})

test('usePage() without a name is any generated page, and satisfies the shared UsePage contract', () => {
  expectTypeOf(usePage).returns.toEqualTypeOf<TypedPage<'Conformance/Home' | 'Conformance/Other' | 'Conformance/Deferred' | 'Conformance/Form'>>()
  expectTypeOf(usePage).toExtend<Client.UsePage>()
  // @ts-expect-error not a generated page name
  usePage<'Conformance/Missing'>()
})

test('PageProps<N> types a page component, route() checks names and parameters', () => {
  expectTypeOf<PageProps<'Conformance/Other'>['title']>().toEqualTypeOf<string>()
  expectTypeOf<PageProps<'Conformance/Other'>['auth']['user']['name']>().toEqualTypeOf<string>()
  expectTypeOf(route('items.update', { item: 1 })).toEqualTypeOf<string>()
  // @ts-expect-error items.update needs {item}
  route('items.update')
  // @ts-expect-error not a named route
  route('items.missing')
})

test('the re-exported types are the shared client types, not copies', () => {
  expectTypeOf<ErrorBags>().toEqualTypeOf<Client.ErrorBags>()
  expectTypeOf<Errors>().toEqualTypeOf<Client.Errors>()
  expectTypeOf<LinkProps>().toEqualTypeOf<Client.LinkProps>()
  expectTypeOf<PageName>().toEqualTypeOf<Client.PageName>()
  expectTypeOf<PageName>().toEqualTypeOf<'Conformance/Home' | 'Conformance/Other' | 'Conformance/Deferred' | 'Conformance/Form'>()
  expectTypeOf<PageProps<'Conformance/Other'>>().toEqualTypeOf<Client.PageProps<'Conformance/Other'>>()
  expectTypeOf<Pages>().toEqualTypeOf<Client.Pages>()
  expectTypeOf<Pages['Conformance/Other']>().toEqualTypeOf<{ title: string }>()
  expectTypeOf<RouteList>().toEqualTypeOf<Client.RouteList>()
  expectTypeOf<keyof RouteList>().toEqualTypeOf<'home' | 'other' | 'deferred' | 'form' | 'form.store' | 'items.update'>()
  expectTypeOf<RouteName>().toEqualTypeOf<Client.RouteName>()
  expectTypeOf<RouteName>().toEqualTypeOf<keyof RouteList>()
  expectTypeOf<SharedProps>().toEqualTypeOf<Client.SharedProps>()
  expectTypeOf<SharedProps>().toEqualTypeOf<{ auth: { user: { name: string } } }>()
  expectTypeOf<TypedPage<'Conformance/Home'>>().toEqualTypeOf<Client.TypedPage<'Conformance/Home'>>()
})
