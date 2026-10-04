import { router as coreRouter } from '@inertiajs/core'
import * as official from '@inertiajs/react'
import * as client from '@orieljs/inertia-client'
import * as adapter from '@orieljs/inertia-react'
import { afterEach, expect, test } from 'vitest'

const exported = adapter as unknown as Record<string, unknown>

afterEach(() => {
  client.defineRoutes({})
})

test('everything @inertiajs/react exports is exported unchanged, except usePage', () => {
  const names = Object.keys(official).filter((name) => name !== 'usePage')
  expect(names).toEqual(expect.arrayContaining(['createInertiaApp', 'Link', 'useForm', 'Head', 'Deferred', 'WhenVisible', 'InfiniteScroll', 'Form', 'router']))
  for (const name of names) expect(exported[name], name).toBe((official as Record<string, unknown>)[name])
})

test('router is the one @inertiajs/core router that @orieljs/inertia-client also uses', () => {
  expect(adapter.router).toBe(coreRouter)
  expect(adapter.router).toBe(client.router)
})

test('the Oriel client helpers are re-exported', () => {
  for (const name of ['route', 'hasRoute', 'currentRoute', 'isCurrentRoute', 'RouteError']) {
    expect(exported[name], name).toBe((client as Record<string, unknown>)[name])
  }
})

test("@orieljs/inertia-client's createForm is not re-exported (the official useForm and Form cover it)", () => {
  expect('createForm' in adapter).toBe(false)
})

test('route() reads the route table the generated routes module defines', () => {
  client.defineRoutes({ 'items.update': { uri: 'items/{item}', methods: ['PUT'] } })
  expect(adapter.hasRoute('items.update')).toBe(true)
  expect(adapter.route('items.update', { item: 3 }, false)).toBe('/items/3')
  expect(() => adapter.route('home')).toThrow(adapter.RouteError)
})
