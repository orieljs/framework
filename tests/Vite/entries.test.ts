import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { oriel, type OrielPluginOptions } from '@orieljs/vite'
import { build, type Plugin, type ResolvedConfig } from 'vite'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-vite-entries-'))
  mkdirSync(join(root, 'resources', 'js'), { recursive: true })
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

type Transform = (code: string, id: string) => { code: string; map: null } | undefined

/** oriel()'s oriel:entries plugin, resolved for a client or an SSR build of the temp app. */
function entries(options: Partial<OrielPluginOptions>, build: { ssr?: boolean } = {}): { plugin: Plugin | undefined; transform: Transform } {
  const plugin = (oriel({ input: 'resources/js/app.ts', types: false, refresh: false, ...options }) as Plugin[]).find((candidate) => candidate.name === 'oriel:entries')
  ;(plugin?.configResolved as ((config: ResolvedConfig) => void) | undefined)?.({ root, command: 'build', build: { ssr: build.ssr ?? false } } as unknown as ResolvedConfig)
  const context = {
    error(message: string): never {
      throw new Error(message)
    },
  }
  const transform: Transform = (code, id) => (plugin!.transform as (this: typeof context, code: string, id: string) => ReturnType<Transform>).call(context, code, id)
  return { plugin, transform }
}

const unwrapped = "import { createInertiaApp } from '@orieljs/inertia-react'\nexport default createInertiaApp({ pages: './pages' })\n"
const wrapped = "import createServer from '@orieljs/inertia-react/server'\nconst renderPage = (page) => page\ncreateServer(renderPage, { port: 13714 })\nexport default renderPage\n"

describe('the SSR entry check', () => {
  test('an SSR build fails when its entry does not start the SSR server', () => {
    const { transform } = entries({ framework: 'react', ssr: 'resources/js/ssr.tsx' }, { ssr: true })
    expect(() => transform(unwrapped, join(root, 'resources/js/ssr.tsx'))).toThrow(
      /The SSR entry .*resources\/js\/ssr\.tsx doesn't start the SSR server.*not `export default createInertiaApp\(\.\.\.\)`/s,
    )
  })

  test('an entry wrapped in the SSR server passes, and so does every other module', () => {
    const { transform } = entries({ framework: 'react', ssr: 'resources/js/ssr.tsx' }, { ssr: true })
    expect(transform(wrapped, join(root, 'resources/js/ssr.tsx'))).toBeUndefined()
    expect(transform(unwrapped, join(root, 'resources/js/pages/Home.tsx'))).toBeUndefined()
  })

  test('without an ssr option the entry is found where @inertiajs/vite looks for it', () => {
    writeFileSync(join(root, 'resources/js/ssr.tsx'), unwrapped)
    const { transform } = entries({ framework: 'react' }, { ssr: true })
    expect(() => transform(unwrapped, join(root, 'resources/js/ssr.tsx'))).toThrow("doesn't start the SSR server")
  })

  test('client builds are not checked', () => {
    const { transform } = entries({ framework: 'react', ssr: 'resources/js/ssr.tsx' })
    expect(transform(unwrapped, join(root, 'resources/js/ssr.tsx'))).toBeUndefined()
  })

  test('no check with SSR off, for Angular (no SSR) or without @inertiajs/vite', () => {
    for (const options of [{ framework: 'react', ssr: false }, { framework: 'angular' }] as const) {
      const { transform } = entries(options, { ssr: true })
      expect(transform(unwrapped, join(root, 'resources/js/ssr.ts'))).toBeUndefined()
      expect(transform(unwrapped, join(root, 'resources/js/app.ts'))).toBeUndefined()
    }
    expect(entries({ framework: 'react', inertia: false }).plugin).toBeUndefined()
  })

  test('a Live app (no framework) has no oriel:entries plugin', () => {
    expect(entries({ input: ['resources/css/app.css', 'resources/js/app.ts'] }).plugin).toBeUndefined()
  })
})

describe('the route module import', () => {
  const routes = "import { defineRoutes } from '@orieljs/inertia-client'\nexport const routes = defineRoutes({})\n"
  const generate = () => {
    mkdirSync(join(root, 'resources/js/oriel'), { recursive: true })
    writeFileSync(join(root, 'resources/js/oriel/routes.ts'), routes)
  }

  test('the client entry and the SSR entry import resources/js/oriel/routes first', () => {
    generate()
    const { transform } = entries({ framework: 'react', input: ['resources/css/app.css', 'resources/js/app.tsx'], ssr: 'resources/js/ssr.tsx' })
    expect(transform('createInertiaApp({})\n', join(root, 'resources/js/app.tsx'))).toEqual({ code: 'import "./oriel/routes.ts";createInertiaApp({})\n', map: null })
    expect(transform(wrapped, join(root, 'resources/js/ssr.tsx'))!.code).toBe(`import "./oriel/routes.ts";${wrapped}`)
    expect(entries({ framework: 'react', input: 'src/main.ts' }).transform('', join(root, 'src/main.ts'))!.code).toBe('import "../resources/js/oriel/routes.ts";')
  })

  test('a stylesheet input, the pages and the dev query variants of other files are left alone', () => {
    generate()
    const { transform } = entries({ framework: 'vue', input: ['resources/css/app.css', 'resources/js/app.ts'] })
    expect(transform('body { color: red }', join(root, 'resources/css/app.css'))).toBeUndefined()
    expect(transform('export default {}', join(root, 'resources/js/pages/Home.vue'))).toBeUndefined()
    expect(transform('export default {}', `${join(root, 'resources/js/pages/Home.vue')}?vue&type=script`)).toBeUndefined()
  })

  test('nothing is imported until route:types has written the module', () => {
    const { transform } = entries({ framework: 'react', input: 'resources/js/app.tsx' })
    expect(transform('createInertiaApp({})\n', join(root, 'resources/js/app.tsx'))).toBeUndefined()
  })

  test('vite build: the route module runs before the entry, and the stylesheet input is built as it is', async () => {
    generate()
    writeFileSync(join(root, 'resources/js/oriel/routes.ts'), "console.log('the route table')\n")
    writeFileSync(join(root, 'resources/js/app.ts'), "console.log('the app')\n")
    mkdirSync(join(root, 'resources/css'), { recursive: true })
    writeFileSync(join(root, 'resources/css/app.css'), 'body { color: red }\n')
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [oriel({ framework: 'react', input: ['resources/css/app.css', 'resources/js/app.ts'], types: false, refresh: false })],
    })
    const manifest = JSON.parse(readFileSync(join(root, 'public/build/manifest.json'), 'utf8')) as Record<string, { file: string }>
    const js = readFileSync(join(root, 'public/build', manifest['resources/js/app.ts']!.file), 'utf8')
    expect(js.indexOf('the route table')).toBeGreaterThan(-1)
    expect(js.indexOf('the route table')).toBeLessThan(js.indexOf('the app'))
    expect(readFileSync(join(root, 'public/build', manifest['resources/css/app.css']!.file), 'utf8')).toBe('body{color:red}\n')
  })
})
