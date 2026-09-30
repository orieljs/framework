import type { AdapterForm, FormHelper, LinkProps, PageProps, RouteArguments } from '@orieljs/inertia-client'
import { expectTypeOf, test } from 'vitest'
import type {} from '../Vite/fixtures/app/resources/js/oriel/pages'
import '../Vite/fixtures/app/resources/js/oriel/routes'

test('a route with required parameters needs them; one without may omit them', () => {
  expectTypeOf<RouteArguments<'posts.index'>>().toEqualTypeOf<[parameters?: Record<never, never> & Record<string, unknown> | import('@orieljs/inertia-client').RouteParameter | import('@orieljs/inertia-client').RouteParameter[], absolute?: boolean]>()
  expectTypeOf<RouteArguments<'posts.show'>[0]>().not.toBeUndefined()
})

test('the form helper types its data and errors', () => {
  type Form = FormHelper<{ title: string }>
  expectTypeOf<Form['data']['title']>().toEqualTypeOf<string>()
  expectTypeOf<Form['errors']>().toEqualTypeOf<Partial<Record<string, string>>>()
  expectTypeOf<AdapterForm<{ title: string }>>().toHaveProperty('post')
})

test('PageProps falls back to loose props for unknown pages', () => {
  expectTypeOf<PageProps<'Posts/Index'>>().toHaveProperty('filters')
  expectTypeOf<LinkProps['method']>().toEqualTypeOf<'get' | 'post' | 'put' | 'patch' | 'delete' | undefined>()
})
