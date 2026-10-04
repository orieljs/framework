import type { AdapterForm, OrielClientApi } from '@orieljs/inertia-client'
import { currentRoute, hasRoute, isCurrentRoute, Link, route, useForm, type LinkProps } from '@orieljs/inertia-react'
import type { ComponentProps } from 'react'
import { expectTypeOf, test } from 'vitest'

test("Oriel's LinkProps names are the official Link's", () => {
  // `data` and `as` are narrower in @inertiajs/react: form-data values (RequestPayload) and a React ElementType.
  expectTypeOf<Omit<LinkProps, 'data' | 'as'>>().toExtend<ComponentProps<typeof Link>>()
  expectTypeOf<ComponentProps<typeof Link>>().toHaveProperty('data')
  expectTypeOf<ComponentProps<typeof Link>>().toHaveProperty('as')
})

test('useForm() has the shared AdapterForm API', () => {
  expectTypeOf(useForm<{ title: string }>).returns.toExtend<AdapterForm<{ title: string }>>()
})

test('the route helpers have the shared OrielClientApi types', () => {
  expectTypeOf({ route, hasRoute, currentRoute, isCurrentRoute }).toEqualTypeOf<OrielClientApi>()
})
