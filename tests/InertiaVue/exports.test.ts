import { router as coreRouter } from '@inertiajs/core'
import * as official from '@inertiajs/vue3'
import * as client from '@orieljs/inertia-client'
import * as adapter from '@orieljs/inertia-vue'
import { describe, expect, test } from 'vitest'

describe('@orieljs/inertia-vue', () => {
  test('re-exports every export of the official Vue adapter, the same values', () => {
    expect(Object.keys(official)).toEqual(expect.arrayContaining(['createInertiaApp', 'Link', 'router', 'useForm', 'usePage']))
    for (const name of Object.keys(official).filter((name) => name !== 'usePage')) {
      expect(adapter[name as keyof typeof adapter], name).toBe(official[name as keyof typeof official])
    }
  })

  test('shares one router with @inertiajs/core and @orieljs/inertia-client', () => {
    expect(adapter.router).toBe(coreRouter)
    expect(client.router).toBe(coreRouter)
  })

  test('re-exports the Oriel route helpers', () => {
    expect(adapter.route).toBe(client.route)
    expect(adapter.hasRoute).toBe(client.hasRoute)
    expect(adapter.currentRoute).toBe(client.currentRoute)
    expect(adapter.isCurrentRoute).toBe(client.isCurrentRoute)
    expect(adapter.RouteError).toBe(client.RouteError)
  })

  test("createForm is the official <Form> helper, not the client's form core", () => {
    expect(adapter.createForm).toBe(official.createForm)
    expect(adapter.createForm).not.toBe(client.createForm)
  })

  test('usePage is the typed wrapper around the official reactive page', () => {
    expect(adapter.usePage).not.toBe(official.usePage)
    expect(adapter.usePage()).toBe(official.usePage())
  })
})
