import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClassRegistry, ConfigRepository, ConsoleKernel, LiveManager, Router, type Application } from '@orieljs/framework/contracts'
import { componentName, Live, LiveComponentManager } from '@orieljs/live'
import { afterEach, describe, expect, test } from 'vitest'
import Counter from './fixtures/app/app/Live/Counter'
import { Child } from './support/components'
import { LiveTest } from './support/LiveTest'

const t = LiveTest.boot()

describe('LiveServiceProvider', () => {
  test('binds the LiveManager contract to one manager', () => {
    expect(t.app.make(LiveManager)).toBeInstanceOf(LiveComponentManager)
    expect(t.app.make(LiveManager)).toBe(t.app.make(LiveComponentManager))
  })

  test('merges the live config defaults', () => {
    expect(t.app.make(ConfigRepository).get('live')).toEqual({
      class_path: t.app.appPath('Live'),
      layout: 'components.layouts.app',
      persistent_middleware: ['auth', 'verified', 'guest', 'can', 'password.confirm'],
    })
  })

  test('registers POST /oriel/live/update as live.update in the web group', () => {
    const route = t.app
      .make(Router)
      .getRoutes()
      .find((candidate) => candidate.getName() === 'live.update')!
    expect(route.uri).toBe('oriel/live/update')
    expect(route.methods).toEqual(['POST'])
    expect((route as unknown as { gatherMiddleware(): unknown[] }).gatherMiddleware()).toContain('web')
  })

  test('requests without X-Oriel-Live are rejected', async () => {
    ;(await t.postJson('/oriel/live/update', { components: [] })).assertStatus(400)
  })

  test('isLiveRequest() reads the X-Oriel-Live header', () => {
    const manager = t.app.make(LiveManager)
    expect(manager.isLiveRequest({ header: (name: string) => (name === 'X-Oriel-Live' ? 'true' : undefined) } as never)).toBe(true)
    expect(manager.isLiveRequest({ header: () => undefined } as never)).toBe(false)
  })
})

describe('discovery', () => {
  test('components under app/Live are registered with Livewire names', () => {
    const registry = t.app.make(ClassRegistry)
    expect(registry.resolve('counter')).toBe(Counter)
    expect(registry.has('posts.create-post')).toBe(true)
  })

  test('names follow the path: Posts/CreatePost.tsx → posts.create-post', () => {
    expect(componentName('Posts/CreatePost.tsx')).toBe('posts.create-post')
    expect(componentName('Admin/Users/UserTable.ts')).toBe('admin.users.user-table')
    expect(componentName('Counter.tsx')).toBe('counter')
  })

  test('Live.component() registers a name; unregistered classes get their kebab-case class name', async () => {
    Live.component('widgets.child', Child)
    expect(t.app.make(ClassRegistry).resolve('widgets.child')).toBe(Child)
    class SearchUsers extends Child {}
    expect(t.app.make(LiveComponentManager).nameOf(SearchUsers)).toBe('search-users')
  })

  test('a class that is not a component cannot be registered', () => {
    expect(() => Live.component('nope', class Nope {} as never)).toThrow('is not a Live component')
  })
})

describe('make:live', () => {
  let base: string | undefined
  afterEach(() => {
    if (base !== undefined) rmSync(base, { recursive: true, force: true })
    base = undefined
  })

  async function run(app: Application, parameters: Record<string, unknown>): Promise<{ code: number; output: string; base: string }> {
    base ??= mkdtempSync(join(tmpdir(), 'oriel-live-'))
    app.make(ConfigRepository).set('live.class_path', join(base, 'app', 'Live'))
    ;(app as unknown as { basePath(path?: string): string }).basePath = (path = '') => join(base!, path)
    const kernel = app.make(ConsoleKernel)
    const code = await kernel.call('make:live', parameters)
    return { code, output: kernel.output(), base: base! }
  }

  test('writes app/Live/<Path>.tsx from the stub', async () => {
    const result = await run(t.app, { name: 'Posts/CreatePost' })
    expect(result.code).toBe(0)
    const file = join(result.base, 'app', 'Live', 'Posts', 'CreatePost.tsx')
    expect(readFileSync(file, 'utf8')).toBe(
      "import { Component } from '@orieljs/framework'\n\nexport default class CreatePost extends Component {\n  render() {\n    return <div></div>\n  }\n}\n",
    )
    expect(result.output).toContain('Component [app/Live/Posts/CreatePost.tsx] created successfully.')
  })

  test('kebab-case names are turned into class names; --test adds a feature test', async () => {
    const result = await run(t.app, { name: 'posts/create-post', '--test': true })
    expect(existsSync(join(result.base, 'app', 'Live', 'Posts', 'CreatePost.tsx'))).toBe(true)
    const test = readFileSync(join(result.base, 'tests', 'Feature', 'Live', 'Posts', 'CreatePost.test.ts'), 'utf8')
    expect(test).toContain("import CreatePost from '../../../../app/Live/Posts/CreatePost'")
    expect(test).toContain("import { TestCase } from '../../../TestCase'")
    expect(test).toContain("test('posts.create-post renders'")
  })

  test('refuses invalid names and existing files (unless --force)', async () => {
    expect((await run(t.app, { name: '9Lives' })).code).toBe(1)
    const first = await run(t.app, { name: 'Counter' })
    expect(first.code).toBe(0)
    const kernel = t.app.make(ConsoleKernel)
    expect(await kernel.call('make:live', { name: 'Counter' })).toBe(1)
    expect(kernel.output()).toContain('already exists')
    expect(await kernel.call('make:live', { name: 'Counter', '--force': true })).toBe(0)
  })
})
