import type { Errors, ErrorBags, PageProps as ClientPageProps, UsePage } from '@orieljs/inertia-client'
import { page, usePage, type PageName, type PageProps, type TypedPage } from '@orieljs/inertia-svelte'
import { expectTypeOf, test } from 'vitest'

// What `oriel inertia:types` generates (resources/js/oriel/pages.d.ts), for this test program only.
declare module '@orieljs/inertia-client' {
  interface Pages {
    'Posts/Index': { posts: Array<{ id: number; title: string }> }
    'Posts/Show': { post: { id: number; title: string } }
  }
  interface SharedPropsRegistry {
    shared: { auth: { user: { name: string } | null } }
  }
}

test('usePage<N>() types the props of page N, the shared props and the errors', () => {
  const current = usePage<'Posts/Show'>()
  expectTypeOf(current.component).toEqualTypeOf<'Posts/Show'>()
  expectTypeOf(current.props.post).toEqualTypeOf<{ id: number; title: string }>()
  expectTypeOf(current.props.auth).toEqualTypeOf<{ user: { name: string } | null }>()
  expectTypeOf(current.props.errors).toEqualTypeOf<Errors & ErrorBags>()
  expectTypeOf(current.flash).toEqualTypeOf<Record<string, unknown>>()
  // @ts-expect-error: Posts/Show has no `posts` prop
  void current.props.posts
})

test('usePage() without a name is any generated page; unknown names are rejected', () => {
  expectTypeOf<PageName>().toEqualTypeOf<'Posts/Index' | 'Posts/Show'>()
  expectTypeOf(usePage()).toEqualTypeOf<TypedPage<'Posts/Index' | 'Posts/Show'>>()
  // @ts-expect-error: not a generated page name
  usePage<'Posts/Missing'>()
})

test('usePage is the shared adapter API, and page is the typed current page', () => {
  expectTypeOf(usePage).toEqualTypeOf<UsePage>()
  expectTypeOf(page).toEqualTypeOf<TypedPage>()
  expectTypeOf(page.props.auth).toEqualTypeOf<{ user: { name: string } | null }>()
})

test('PageProps is the inertia-client type', () => {
  expectTypeOf<PageProps<'Posts/Index'>>().toEqualTypeOf<ClientPageProps<'Posts/Index'>>()
  expectTypeOf<PageProps<'Posts/Index'>['posts']>().toEqualTypeOf<Array<{ id: number; title: string }>>()
})
