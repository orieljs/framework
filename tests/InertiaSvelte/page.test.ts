// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import * as official from '@inertiajs/svelte'
import { page, usePage } from '@orieljs/inertia-svelte'
import { expect, test } from 'vitest'

test('usePage() and page are the official reactive page object, not a copy', () => {
  expect(usePage()).toBe(official.usePage())
  expect(page).toBe(official.page)
  expect(usePage<'Posts/Show'>()).toBe(page)
})
