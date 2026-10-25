import { describe, expect, test } from 'vitest'
import { hoverFor } from '../../src/Oriel/VSCode/core/hovers'
import { docs, info, SECRET } from './fixture'

const range: [number, number] = [10, 20]
const lastLine = (markdown: string | undefined) => markdown?.trim().split('\n').at(-1)

describe('hoverFor', () => {
  test("a rule shows its docs, and links to the rule's section", () => {
    const hover = hoverFor({ kind: 'rule', segment: 'required', range, parameter: null }, info, docs, 'x.ts')
    expect(hover).toContain(docs.get('required')!.markdown)
    expect(lastLine(hover)).toContain('(https://orieljs.vercel.app/docs/validation#required)')
    expect(hoverFor({ kind: 'rule', segment: 'requird', range, parameter: null }, info, docs, 'x.ts')).toBeUndefined()
  })

  test('a config key shows its value and the file it comes from', () => {
    const hover = hoverFor({ kind: 'config', text: 'app.name', range }, info, docs, 'x.ts')
    expect(hover).toContain("'app'")
    expect(hover).toContain('config/app.ts')
    expect(lastLine(hover)).toContain('(https://orieljs.vercel.app/docs/configuration')
  })

  test(".env's name says whether .env sets it, and shows .env.example's value, never .env's", () => {
    const hover = hoverFor({ kind: 'env', text: 'DB_PASSWORD', range }, info, docs, 'x.ts')
    expect(hover).toContain('set in .env')
    expect(hover).toContain('change-me')
    expect(hover).not.toContain(SECRET)
    expect(lastLine(hover)).toContain('(https://orieljs.vercel.app/docs/configuration')
  })

  test("a view's file, a page's file", () => {
    const view = hoverFor({ kind: 'view', text: 'welcome', range }, info, docs, 'x.ts')
    expect(view).toContain('resources/views/welcome.tsx')
    expect(lastLine(view)).toContain('(https://orieljs.vercel.app/docs/views')
    const page = hoverFor({ kind: 'inertia', text: 'Posts/Show', range }, info, docs, 'x.ts')
    expect(page).toContain('resources/js/pages/Posts/Show.tsx')
    expect(lastLine(page)).toContain('(https://orieljs.vercel.app/docs/inertia')
  })

  test("a route's URI, methods, middleware and action", () => {
    const hover = hoverFor({ kind: 'route', text: 'posts.show', range }, info, docs, 'x.ts')
    for (const part of ['posts/{post}', 'GET|HEAD', 'auth', 'PostController@show']) expect(hover).toContain(part)
    expect(lastLine(hover)).toContain('(https://orieljs.vercel.app/docs/routing#named-routes)')
  })

  test("a Live action or property: the component and the member", () => {
    const action = hoverFor({ kind: 'live-action', text: 'save', range, component: 'Posts' }, info, docs, 'app/Live/Posts.tsx')
    expect(action).toContain('save')
    expect(action).toContain('posts')
    expect(lastLine(action)).toContain('(https://orieljs.vercel.app/docs/live')
    expect(hoverFor({ kind: 'live-property', text: 'title', range, component: 'Posts' }, info, docs, 'app/Live/Posts.tsx')).toContain('title')
  })

  test('nothing for what the app does not have', () => {
    expect(hoverFor({ kind: 'config', text: 'app.nope', range }, info, docs, 'x.ts')).toBeUndefined()
    expect(hoverFor({ kind: 'view', text: 'nope', range }, info, docs, 'x.ts')).toBeUndefined()
    expect(hoverFor({ kind: 'route', text: 'nope', range }, info, docs, 'x.ts')).toBeUndefined()
  })
})
