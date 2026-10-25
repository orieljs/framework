import { describe, expect, test } from 'vitest'
import { completionsFor } from '../../src/Oriel/VSCode/core/completions'
import { docs, info, SECRET } from './fixture'

const range: [number, number] = [40, 44]

describe('rule completions', () => {
  test('every rule the app has, the documented ones with their docs', () => {
    const items = completionsFor({ kind: 'rule', segment: '', range: [40, 40], parameter: null }, info, docs, 'app/Http/Requests/PostRequest.ts')
    // ide:info lists the validator's rules; bail, nullable and sometimes are flags it reads itself, valid in every app.
    expect(items.map((item) => item.label)).toEqual([...info.rules, 'bail', 'nullable', 'sometimes'].sort())
    const required = items.find((item) => item.label === 'required')
    expect(required).toMatchObject({ insertText: 'required', range: [40, 40], documentation: docs.get('required')?.markdown })
    expect(items.filter((item) => item.documentation === undefined).every((item) => !docs.has(item.label))).toBe(true)
  })

  test("dimensions:'s keys, and nothing for any other rule's parameters", () => {
    const dimensions = completionsFor({ kind: 'rule', segment: 'dimensions', range, parameter: { text: 'max', range: [60, 63] } }, info, docs, 'x.ts')
    expect(dimensions.map((item) => item.label)).toEqual(['min_width', 'max_width', 'min_height', 'max_height', 'width', 'height', 'ratio'])
    expect(dimensions[0]).toMatchObject({ insertText: 'min_width=', range: [60, 63] })
    expect(completionsFor({ kind: 'rule', segment: 'max', range, parameter: { text: '2', range: [60, 61] } }, info, docs, 'x.ts')).toEqual([])
    expect(completionsFor({ kind: 'rule', segment: 'in', range, parameter: { text: '', range: [60, 60] } }, info, docs, 'x.ts')).toEqual([])
  })
})

describe('config and env completions', () => {
  test("after app., the app.* keys only, with the value or else the file as detail", () => {
    const items = completionsFor({ kind: 'config', text: 'app.', range }, info, docs, 'x.ts')
    expect(items.length).toBeGreaterThan(5)
    expect(items.every((item) => item.label.startsWith('app.'))).toBe(true)
    expect(items.find((item) => item.label === 'app.debug')).toMatchObject({ detail: 'true', insertText: 'app.debug', range })
    // The app's name: create-oriel-app writes APP_NAME, here "app".
    expect(items.find((item) => item.label === 'app.name')?.detail).toBe("'app'")
    // ide:info leaves out the value of a key that looks secret: the file stands in for it.
    expect(items.find((item) => item.label === 'app.key')?.detail).toBe('config/app.ts')
  })

  test('with nothing typed yet, every key', () => {
    expect(completionsFor({ kind: 'config', text: '', range }, info, docs, 'x.ts')).toHaveLength(info.config.length)
  })

  test(".env.example's value, never .env's", () => {
    const items = completionsFor({ kind: 'env', text: 'DB_', range }, info, docs, 'x.ts')
    expect(items.map((item) => item.label)).toEqual(info.env.map((entry) => entry.name))
    expect(items.find((item) => item.label === 'DB_PASSWORD')?.detail).toBe('change-me')
    expect(JSON.stringify(items)).not.toContain(SECRET)
  })
})

describe('view, Live, route and page completions', () => {
  test("the app's views, with their files", () => {
    const items = completionsFor({ kind: 'view', text: '', range }, info, docs, 'x.ts')
    expect(items.map((item) => item.label)).toEqual(['app', 'partials.appearance', 'welcome'])
    expect(items.find((item) => item.label === 'welcome')?.detail).toBe('resources/views/welcome.tsx')
  })

  test("the component's actions for an event, its properties for o:model", () => {
    const file = 'app/Live/Posts.tsx'
    expect(completionsFor({ kind: 'live-action', text: '', range, component: 'Posts' }, info, docs, file).map((item) => item.label)).toEqual(['save'])
    expect(completionsFor({ kind: 'live-property', text: '', range, component: 'Posts' }, info, docs, file).map((item) => item.label)).toEqual(['title'])
    expect(completionsFor({ kind: 'live-action', text: '', range, component: null }, info, docs, 'resources/views/card.tsx')).toEqual([])
  })

  test('route and page names are left to TypeScript', () => {
    expect(completionsFor({ kind: 'route', text: '', range }, info, docs, 'x.ts')).toEqual([])
    expect(completionsFor({ kind: 'inertia', text: '', range }, info, docs, 'x.ts')).toEqual([])
  })
})
