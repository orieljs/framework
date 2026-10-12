import type { Page, VisitOptions } from '@inertiajs/core'
import type { LinkProps } from '@orieljs/inertia-client'
import { expectTypeOf, test } from 'vitest'

test("preserveScroll and preserveState take what Inertia's visits take: a boolean, 'errors' or a function of the page", () => {
  expectTypeOf<LinkProps['preserveScroll']>().toEqualTypeOf<VisitOptions['preserveScroll'] | undefined>()
  expectTypeOf<LinkProps['preserveState']>().toEqualTypeOf<VisitOptions['preserveState'] | undefined>()
  const keep = (page: Page) => page.component === 'Posts/Index'
  expectTypeOf({ href: '/posts', preserveScroll: keep, preserveState: 'errors' as const }).toExtend<LinkProps>()
  expectTypeOf({ href: '/posts', preserveScroll: true }).toExtend<LinkProps>()
  expectTypeOf({ href: '/posts', preserveScroll: 'always' }).not.toExtend<LinkProps>()
})
