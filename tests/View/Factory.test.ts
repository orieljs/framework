import { join } from 'node:path'
import type { View } from '@orieljs/contracts'
import { Factory, FileViewFinder, InvalidViewError, TsxView, ViewNotFoundError, ViewRenderError } from '@orieljs/view'
import { describe, expect, test, vi } from 'vitest'

const fixtures = join(import.meta.dirname, 'fixtures')
const root = join(fixtures, 'views')
const factory = () => new Factory(new FileViewFinder([root]))

describe('FileViewFinder', () => {
  test('dotted and slashed names map to nested files, .tsx first', () => {
    const finder = new FileViewFinder([root])
    expect(finder.find('welcome')).toBe(join(root, 'welcome.tsx'))
    expect(finder.find('posts.index')).toBe(join(root, 'posts/index.tsx'))
    expect(finder.find('posts/index')).toBe(join(root, 'posts/index.tsx'))
    expect(finder.find('plain')).toBe(join(root, 'plain.ts'))
    expect(finder.find('dup')).toBe(join(root, 'dup.tsx'))
  })

  test('missing views throw Laravel\'s message and list the searched files', () => {
    const finder = new FileViewFinder([root])
    expect(() => finder.find('missing')).toThrow('View [missing] not found.')
    try {
      finder.find('missing')
    } catch (error) {
      expect((error as ViewNotFoundError).searched).toContain(join(root, 'missing.tsx'))
      expect(error).toMatchObject({ kind: 'Server', status: 500, view: 'missing' })
    }
  })

  test('names cannot climb out of a location', () => {
    const finder = new FileViewFinder([join(root, 'posts')])
    for (const name of ['..', '../welcome', '...welcome', 'a..b', '/etc/passwd', '', 'x.']) {
      expect(() => finder.find(name)).toThrow(ViewNotFoundError)
    }
  })

  test('locations are searched in order; namespaces use ns::name', () => {
    const finder = new FileViewFinder([join(root, 'partials')])
    finder.addLocation(root)
    expect(finder.find('nav')).toBe(join(root, 'partials/nav.tsx'))
    expect(finder.find('welcome')).toBe(join(root, 'welcome.tsx'))
    finder.addNamespace('mail', join(fixtures, 'mail'))
    expect(finder.find('mail::message')).toBe(join(fixtures, 'mail/message.tsx'))
    expect(() => finder.find('nope::message')).toThrow('View [nope::message] not found.')
    expect(finder.getHints()).toEqual({ mail: [join(fixtures, 'mail')] })
  })
})

describe('Factory', () => {
  test('make() renders the default-export component with the data as props', async () => {
    const view = factory().make('welcome', { name: '<Ann>' })
    expect(view).toBeInstanceOf(TsxView)
    expect(view.name).toBe('welcome')
    expect(await view.render()).toBe('<h1>Welcome, &lt;Ann&gt;</h1>')
  })

  test('make() throws for a missing view; exists() answers without throwing', () => {
    const views = factory()
    expect(() => views.make('missing')).toThrow(ViewNotFoundError)
    expect(views.exists('errors.404')).toBe(true)
    expect(views.exists('errors.500')).toBe(false)
    expect(views.exists('../secret')).toBe(false)
  })

  test('async views and layout components', async () => {
    const html = await factory().make('posts.index', { posts: [{ title: 'One' }, { title: 'Two' }], appName: 'Blog' }).render()
    expect(html).toBe(
      '<!DOCTYPE html><html lang="en"><head><title>Blog: Posts</title></head><body><ul><li>One</li><li>Two</li></ul></body></html>',
    )
  })

  test('share() data reaches every view; view data wins', async () => {
    const views = factory()
    views.share('name', 'shared')
    views.share({ appName: 'Blog' })
    expect(await views.make('welcome').render()).toBe('<h1>Welcome, shared</h1>')
    expect(await views.make('welcome', { name: 'own' }).render()).toBe('<h1>Welcome, own</h1>')
    expect(views.getShared()).toEqual({ name: 'shared', appName: 'Blog' })
  })

  test('with() adds data by key or object; getData() is own data, gatherData() includes shared', async () => {
    const views = factory()
    views.share('appName', 'Blog')
    const view = views.make('welcome').with('name', 'A').with({ extra: 1 })
    expect(view.getData()).toEqual({ name: 'A', extra: 1 })
    expect(view.gatherData()).toEqual({ appName: 'Blog', name: 'A', extra: 1 })
    expect(await view.render()).toBe('<h1>Welcome, A</h1>')
  })

  test('composers run before matching views render, in registration order, and may be async', async () => {
    const views = factory()
    const seen: string[] = []
    views.composer('*', (view) => void seen.push(`all:${view.name}`))
    views.composer(['posts.*', 'welcome'], async (view: View) => {
      await Promise.resolve()
      seen.push(`some:${view.name}`)
      view.with('name', 'composed')
    })
    views.composer('errors.*', () => void seen.push('never'))
    expect(await views.make('welcome').render()).toBe('<h1>Welcome, composed</h1>')
    expect(seen).toEqual(['all:welcome', 'some:welcome'])
  })

  test('toHtml() returns the last render and throws before the first one', async () => {
    const view = factory().make('welcome', { name: 'A' })
    expect(() => view.toHtml()).toThrow(ViewRenderError)
    await view.render()
    expect(view.toHtml()).toBe('<h1>Welcome, A</h1>')
  })

  test('a view can render another view inline', async () => {
    const views = factory()
    expect(await views.make('page', { nav: views.make('partials.nav', { active: 'blog' }) }).render()).toBe(
      '<div><nav>blog</nav><main>page</main></div>',
    )
  })

  test('.ts views without JSX work, and error pages get status and message', async () => {
    const views = factory()
    expect(await views.make('plain', { text: 'a&b' }).render()).toBe('plain: a&amp;b')
    expect(await views.make('errors.404', { status: 404, message: 'Not Found' }).render()).toBe('<h1>404 | Not Found</h1>')
  })

  test('first() picks the first view that exists', async () => {
    const views = factory()
    expect(views.first(['custom.welcome', 'welcome'], { name: 'B' }).name).toBe('welcome')
    expect(() => views.first(['a', 'b'])).toThrow('View [a, b] not found.')
  })

  test('namespaced views', async () => {
    const views = factory().addNamespace('mail', join(fixtures, 'mail'))
    expect(await views.make('mail::message', { body: 'Hi' }).render()).toBe('<table><tr><td>Hi</td></tr></table>')
  })

  test('one factory renders a view the same each time, and a broken one fails the same each time', async () => {
    const views = factory()
    const first = await views.make('welcome', { name: 'A' }).render()
    expect(await views.make('welcome', { name: 'A' }).render()).toBe(first)
    expect(await views.make('welcome', { name: 'B' }).render()).not.toBe(first)
    for (let i = 0; i < 2; i++) await expect(views.make('broken').render()).rejects.toThrow(InvalidViewError)
  })

  test('a view whose import failed is imported again on the next render, and once it loads only once', async () => {
    const views = factory()
    // Whether importing the same file again can succeed is the runtime's to say (Node 24 looks again; Node 22 and Bun
    // remember the failure), so the first failure is made here.
    const imports = vi.spyOn(views as unknown as { import(path: string, name: string): Promise<unknown> }, 'import')
    imports.mockRejectedValueOnce(new Error('Cannot find module'))
    await expect(views.make('welcome', { name: 'A' }).render()).rejects.toThrow('Cannot find module')
    for (let i = 0; i < 2; i++) expect(await views.make('welcome', { name: 'A' }).render()).toBe('<h1>Welcome, A</h1>')
    expect(imports).toHaveBeenCalledTimes(2)
  })

  test('a file without a default-export component is an InvalidViewError', async () => {
    await expect(factory().make('broken').render()).rejects.toThrow(InvalidViewError)
    await expect(factory().make('broken').render()).rejects.toThrow('must default-export a component function')
    await expect(factory().make('broken').render()).rejects.toMatchObject({ kind: 'Server', status: 500 })
  })
})
