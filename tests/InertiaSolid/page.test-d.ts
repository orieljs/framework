import type { PrefetchOptions, VisitOptions } from '@inertiajs/core'
import type { AdapterForm, LinkProps as ClientLinkProps, UsePage } from '@orieljs/inertia-client'
import { usePage, type LinkProps, type PageProps, type SolidForm, type TypedPage } from '@orieljs/inertia-solid'
import { expectTypeOf, test } from 'vitest'

// What `oriel inertia:types` generates for an app (resources/js/oriel/pages.d.ts).
declare module '@orieljs/inertia-client' {
  interface Pages {
    'Posts/Index': { posts: Array<{ id: number; title: string }> }
    'Posts/Show': { post: { id: number; title: string } }
  }
  interface SharedPropsRegistry {
    shared: { auth: { user: { name: string } | null } }
  }
}

test('usePage<N>() returns the typed page: its own props, the shared props and the errors', () => {
  type Index = ReturnType<typeof usePage<'Posts/Index'>>
  expectTypeOf<Index>().toEqualTypeOf<TypedPage<'Posts/Index'>>()
  expectTypeOf<Index['component']>().toEqualTypeOf<'Posts/Index'>()
  expectTypeOf<Index['props']['posts']>().toEqualTypeOf<Array<{ id: number; title: string }>>()
  expectTypeOf<Index['props']['auth']>().toEqualTypeOf<{ user: { name: string } | null }>()
  expectTypeOf<Index['props']>().toHaveProperty('errors')
  expectTypeOf<PageProps<'Posts/Show'>['post']['title']>().toEqualTypeOf<string>()
})

test('usePage() only accepts generated page names, and matches the shared adapter API', () => {
  // @ts-expect-error: not a page
  expectTypeOf<ReturnType<typeof usePage<'Posts/Missing'>>>().not.toBeNever()
  expectTypeOf<ReturnType<typeof usePage>['component']>().toEqualTypeOf<'Posts/Index' | 'Posts/Show'>()
  expectTypeOf(usePage).toExtend<UsePage>()
})

test('Link takes the shared LinkProps', () => {
  expectTypeOf<LinkProps>().toExtend<ClientLinkProps>()
  expectTypeOf<LinkProps['href']>().toEqualTypeOf<string>()
  expectTypeOf<LinkProps['method']>().toEqualTypeOf<'get' | 'post' | 'put' | 'patch' | 'delete' | undefined>()
  expectTypeOf<LinkProps['prefetch']>().toEqualTypeOf<boolean | 'hover' | 'click' | 'mount' | undefined>()
})

test("Link's visit callbacks and options are core's", () => {
  expectTypeOf<LinkProps['onBefore']>().toEqualTypeOf<VisitOptions['onBefore']>()
  expectTypeOf<LinkProps['onSuccess']>().toEqualTypeOf<VisitOptions['onSuccess']>()
  expectTypeOf<LinkProps['onPrefetched']>().toEqualTypeOf<VisitOptions['onPrefetched']>()
  expectTypeOf<LinkProps['queryStringArrayFormat']>().toEqualTypeOf<VisitOptions['queryStringArrayFormat']>()
  expectTypeOf<LinkProps['cacheFor']>().toEqualTypeOf<PrefetchOptions['cacheFor'] | undefined>()
})

test('useForm returns the shared form API, typed by its data', () => {
  expectTypeOf<SolidForm<{ title: string }>>().toExtend<AdapterForm<{ title: string }>>()
  expectTypeOf<SolidForm<{ title: string }>['data']['title']>().toEqualTypeOf<string>()
})
