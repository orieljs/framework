import type { SharedPageProps } from '@inertiajs/core'
import type { InertiaLinkProps } from '@inertiajs/vue3'
import type { ComponentCustomProperties } from 'vue'
import type * as client from '@orieljs/inertia-client'
import type { Errors, ErrorBags, SharedProps, UsePage } from '@orieljs/inertia-client'
import type * as adapter from '@orieljs/inertia-vue'
import { Link, useForm, usePage, type LinkProps, type PageName, type PageProps, type TypedPage } from '@orieljs/inertia-vue'
import { describe, expectTypeOf, test } from 'vitest'

// What `oriel inertia:types` generates for an app (resources/js/oriel/pages.d.ts). Augments this program only.
declare module '@orieljs/inertia-client' {
  interface Pages {
    'Posts/Index': { posts: Array<{ id: number; title: string }>; filters: { search: string | null } }
    'Posts/Show': { post: { id: number; title: string } }
  }
  interface SharedPropsRegistry {
    shared: { auth: { user: { name: string } | null } }
  }
}

describe('usePage', () => {
  test("usePage<'X'>() types the page's own props, the shared props and the errors", () => {
    const page = usePage<'Posts/Index'>()
    expectTypeOf(page).toEqualTypeOf<TypedPage<'Posts/Index'>>()
    expectTypeOf(page.component).toEqualTypeOf<'Posts/Index'>()
    expectTypeOf(page.props.posts).toEqualTypeOf<Array<{ id: number; title: string }>>()
    expectTypeOf(page.props.filters.search).toEqualTypeOf<string | null>()
    expectTypeOf(page.props.auth.user).toEqualTypeOf<{ name: string } | null>()
    expectTypeOf(page.props.errors).toEqualTypeOf<Errors & ErrorBags>()
    expectTypeOf(page.flash).toEqualTypeOf<Record<string, unknown>>()
    expectTypeOf(page.props).toEqualTypeOf<PageProps<'Posts/Index'>>()
  })

  test("another page's props are not there", () => {
    const page = usePage<'Posts/Show'>()
    expectTypeOf(page.props.post.title).toEqualTypeOf<string>()
    expectTypeOf(page.props).not.toHaveProperty('posts')
  })

  test('without a name, the component is any generated page name', () => {
    expectTypeOf(usePage().component).toEqualTypeOf<'Posts/Index' | 'Posts/Show'>()
    expectTypeOf<PageName>().toEqualTypeOf<'Posts/Index' | 'Posts/Show'>()
  })

  test('only generated page names are accepted', () => {
    // @ts-expect-error: not a page of this app
    usePage<'Posts/Missing'>()
  })

  test('it is the usePage every Oriel adapter shares', () => {
    expectTypeOf(usePage).toExtend<UsePage>()
  })
})

describe('the official API keeps its types', () => {
  test('useForm types its fields and errors', () => {
    const form = useForm({ title: '', tags: [] as string[] })
    expectTypeOf(form.title).toEqualTypeOf<string>()
    expectTypeOf(form.tags).toEqualTypeOf<string[]>()
    expectTypeOf(form.errors.title).toEqualTypeOf<string | undefined>()
    expectTypeOf(form.data()).toEqualTypeOf<{ title: string; tags: string[] }>()
    expectTypeOf(form.post).parameter(0).toEqualTypeOf<string>()
  })

  test("Oriel's LinkProps are props of the official Link (data is wider in Oriel: any record, not RequestPayload)", () => {
    expectTypeOf<Omit<LinkProps, 'data'>>().toExtend<InertiaLinkProps>()
    expectTypeOf<InstanceType<typeof Link>['$props']>().toHaveProperty('preserveState')
  })
})

describe('the Oriel client types', () => {
  test('every type the adapter re-exports is the inertia-client type', () => {
    expectTypeOf<adapter.ErrorBags>().toEqualTypeOf<client.ErrorBags>()
    expectTypeOf<adapter.Errors>().toEqualTypeOf<client.Errors>()
    expectTypeOf<adapter.LinkProps>().toEqualTypeOf<client.LinkProps>()
    expectTypeOf<adapter.PageName>().toEqualTypeOf<client.PageName>()
    expectTypeOf<adapter.PageProps<'Posts/Index'>>().toEqualTypeOf<client.PageProps<'Posts/Index'>>()
    expectTypeOf<adapter.Pages>().toEqualTypeOf<client.Pages>()
    expectTypeOf<adapter.RouteList>().toEqualTypeOf<client.RouteList>()
    expectTypeOf<adapter.RouteName>().toEqualTypeOf<client.RouteName>()
    expectTypeOf<adapter.SharedProps>().toEqualTypeOf<client.SharedProps>()
    expectTypeOf<adapter.TypedPage<'Posts/Index'>>().toEqualTypeOf<client.TypedPage<'Posts/Index'>>()
  })
})

describe('the official types', () => {
  test('$page in templates carries the generated shared props', () => {
    expectTypeOf<ComponentCustomProperties['$page']['props']['auth']>().toEqualTypeOf<{ user: { name: string } | null }>()
  })

  test("@inertiajs/core's SharedPageProps is the generated SharedProps", () => {
    expectTypeOf<SharedPageProps>().toEqualTypeOf<SharedProps>()
  })
})
