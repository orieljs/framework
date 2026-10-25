import { describe, expect, test } from 'vitest'
import { definitionFor } from '../../src/Oriel/VSCode/core/definitions'
import { info, read } from './fixture'

const range: [number, number] = [10, 20]

/** The text at a definition, to check where it points. */
const at = (target: { file: string; offset: number } | undefined, length = 20) => target && read(target.file)?.slice(target.offset, target.offset + length)

describe('definitionFor', () => {
  test('a config key: its property in config/<file>.ts', () => {
    const target = definitionFor({ kind: 'config', text: 'app.name', range }, info, read, 'x.ts')
    expect(target?.file).toBe('config/app.ts')
    expect(at(target, 5)).toBe('name:')
    expect(at(definitionFor({ kind: 'config', text: 'app.timezone', range }, info, read, 'x.ts'), 9)).toBe('timezone:')
  })

  test("an env name: its line in .env.example, not a commented-out one", () => {
    const target = definitionFor({ kind: 'env', text: 'DB_PASSWORD', range }, info, read, 'x.ts')
    expect(target?.file).toBe('.env.example')
    expect(at(target, 12)).toBe('DB_PASSWORD=')
  })

  test("a view, a page: the file", () => {
    expect(definitionFor({ kind: 'view', text: 'welcome', range }, info, read, 'x.ts')).toEqual({ file: 'resources/views/welcome.tsx', offset: 0 })
    expect(definitionFor({ kind: 'inertia', text: 'Posts/Show', range }, info, read, 'x.ts')).toEqual({ file: 'resources/js/pages/Posts/Show.tsx', offset: 0 })
  })

  test("a route: its .name('…') in routes/", () => {
    const target = definitionFor({ kind: 'route', text: 'posts.show', range }, info, read, 'x.ts')
    expect(target?.file).toBe('routes/web.ts')
    expect(at(target, 18)).toBe("name('posts.show')")
  })

  test("a Live action or property: its member in the component's file", () => {
    const action = definitionFor({ kind: 'live-action', text: 'save', range, component: 'Posts' }, info, read, 'app/Live/Posts.tsx')
    expect(action?.file).toBe('app/Live/Posts.tsx')
    expect(at(action, 5)).toBe('save(')
    expect(at(definitionFor({ kind: 'live-action', text: 'save(1)', range, component: 'Posts' }, info, read, 'app/Live/Posts.tsx'), 5)).toBe('save(')
    expect(at(definitionFor({ kind: 'live-property', text: 'title', range, component: 'Posts' }, info, read, 'app/Live/Posts.tsx'), 7)).toBe("title =")
  })

  test('nothing for a rule, or for what the app does not have', () => {
    expect(definitionFor({ kind: 'rule', segment: 'required', range, parameter: null }, info, read, 'x.ts')).toBeUndefined()
    expect(definitionFor({ kind: 'view', text: 'nope', range }, info, read, 'x.ts')).toBeUndefined()
    expect(definitionFor({ kind: 'route', text: 'nope', range }, info, read, 'x.ts')).toBeUndefined()
    expect(definitionFor({ kind: 'live-action', text: '$refresh', range, component: 'Posts' }, info, read, 'app/Live/Posts.tsx')).toBeUndefined()
  })
})
