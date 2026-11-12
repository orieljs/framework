import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/framework'
import { afterEach, describe, expect, test } from 'vitest'
import { ExportError, exportSite, type ExportOptions } from '../../src/Oriel/Http/export/export'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app under tests/ (so its files can import the framework), removed after the test. */
function writeApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-export-'))
  dirs.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

const page = (body: string) => `<!doctype html><html><body>${body}</body></html>`

const SITE = {
  'config/app.ts': `export default { name: 'Export', env: 'production', debug: false, url: 'https://app.test', key: 'base64:ZXhwb3J0LWZpeHR1cmUta2V5LTMyLWJ5dGVzLWxvbmc=' }\n`,
  'config/session.ts': `export default { driver: 'array' }\n`,
  'routes/web.ts': `import { Route, redirect, response } from '@orieljs/framework'
Route.get('/', () => ${JSON.stringify(page('<a href="/about">About</a><a href="/docs/a">A</a><a href="/old">Old</a><a href="mailto:x@app.test">Mail</a><a href="/robots.txt">Robots</a>'))})
Route.get('/about', () => ${JSON.stringify(page('About'))})
Route.get('/docs/{slug}', (slug: string) => slug === 'a' ? ${JSON.stringify(page('<a href="b">B</a>'))} : ${JSON.stringify(page('B'))})
Route.get('/old', () => redirect('/about'))
Route.get('/feed.xml', () => response('<rss/>', 200, { 'Content-Type': 'application/xml' }))
Route.get('/broken', () => { throw new Error('boom') })
`,
  'resources/views/errors/404.tsx': 'export default function NotFound() { return <h1>Not found</h1> }\n',
  'public/robots.txt': 'User-agent: *\n',
}

async function run(files: Record<string, string>, options: Partial<ExportOptions> = {}) {
  const base = writeApp(files)
  const app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts' }).create()
  await app.boot()
  const output = join(base, 'dist')
  const result = await exportSite(app, {
    output,
    baseUrl: 'https://app.test',
    crawl: true,
    paths: [],
    exclude: [],
    fileNames: 'html',
    publicPath: join(base, 'public'),
    ...options,
  })
  return { base, output, result, read: (file: string) => readFileSync(join(output, file), 'utf8') }
}

describe('exportSite', () => {
  test('leaves index.ts and dotfiles out and keeps .well-known/', async () => {
    const { output } = await run({
      ...SITE,
      'public/index.ts': 'entry source\n',
      'public/.htaccess': 'deny\n',
      'public/.well-known/security.txt': 'Contact: x\n',
      'public/.nojekyll': '',
    })
    expect(existsSync(join(output, 'index.ts'))).toBe(false)
    expect(existsSync(join(output, '.htaccess'))).toBe(false)
    // GitHub Pages hides files starting with _ (Vite's _plugin-vue_export-helper chunk) without it.
    expect(existsSync(join(output, '.nojekyll'))).toBe(true)
    expect(readFileSync(join(output, '.well-known/security.txt'), 'utf8')).toBe('Contact: x\n')
  })

  test('exports every page found from /, and the paths it is given', async () => {
    const { output, result, read } = await run(SITE, { paths: ['/feed.xml'] })
    for (const file of ['index.html', 'about.html', 'docs/a.html', 'docs/b.html', 'feed.xml']) expect(existsSync(join(output, file)), file).toBe(true)
    expect(read('about.html')).toContain('About')
    expect(read('feed.xml')).toBe('<rss/>')
    expect(result.pages).toEqual(['/', '/feed.xml', '/about', '/docs/a', '/docs/b'])
    expect(result.redirects).toEqual([{ path: '/old', location: 'https://app.test/about' }])
    expect(existsSync(join(output, 'old.html'))).toBe(false)
  })

  test("a redirect's target is exported, even when no page links to it", async () => {
    const routes = SITE['routes/web.ts'] + "Route.get('/moved', () => redirect('/hidden'))\nRoute.get('/hidden', () => " + JSON.stringify(page('Hidden')) + ')\n'
    const { result } = await run({ ...SITE, 'routes/web.ts': routes }, { paths: ['/moved'] })
    expect(result.redirects).toContainEqual({ path: '/moved', location: 'https://app.test/hidden' })
    expect(result.pages).toContain('/hidden')
  })

  test("exports the 404 page as 404.html, and copies public/ (a public file isn't requested)", async () => {
    const { output, result, read } = await run(SITE)
    expect(result.notFoundPage).toBe(true)
    expect(read('404.html')).toContain('Not found')
    expect(read('robots.txt')).toBe('User-agent: *\n')
    expect(result.pages).not.toContain('/robots.txt')
    expect(existsSync(join(output, '.oriel-export'))).toBe(true)
  })

  test('a page that answers 500 stops the export, and the last export stays as it was', async () => {
    const base = writeApp(SITE)
    const app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts' }).create()
    await app.boot()
    const output = join(base, 'dist')
    mkdirSync(output)
    writeFileSync(join(output, '.oriel-export'), '')
    writeFileSync(join(output, 'index.html'), 'the last export')
    const options: ExportOptions = { output, baseUrl: 'https://app.test', crawl: true, paths: ['/broken'], exclude: [], fileNames: 'html', publicPath: false }
    const error = await exportSite(app, options).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ExportError)
    expect(error).toMatchObject({ path: '/broken', status: 500 })
    expect(readFileSync(join(output, 'index.html'), 'utf8')).toBe('the last export')
  })

  test("refuses an output it didn't make, and deletes nothing", async () => {
    const base = writeApp(SITE)
    const app = await Application.configure({ basePath: base }).withRouting({ web: 'routes/web.ts' }).create()
    await app.boot()
    mkdirSync(join(base, 'dist'))
    writeFileSync(join(base, 'dist', 'mine.txt'), 'keep me')
    const options: ExportOptions = { output: join(base, 'dist'), baseUrl: 'https://app.test', crawl: true, paths: [], exclude: [], fileNames: 'html', publicPath: false }
    await expect(exportSite(app, options)).rejects.toThrow(/wasn't made by oriel export/)
    await expect(exportSite(app, { ...options, output: base })).rejects.toThrow(/wasn't made by oriel export/)
    expect(readFileSync(join(base, 'dist', 'mine.txt'), 'utf8')).toBe('keep me')
  })

  test('refuses while the dev server runs', async () => {
    await expect(run({ ...SITE, 'public/hot': 'http://localhost:5173' })).rejects.toThrow(/npm run dev/)
  })

  test('crawl: false exports only / and the paths given; exclude leaves pages out', async () => {
    expect((await run(SITE, { crawl: false, paths: ['/about'] })).result.pages).toEqual(['/', '/about'])
    expect((await run(SITE, { exclude: ['/docs/*'] })).result.pages).toEqual(['/', '/about'])
  })

  test("the directory style writes <path>/index.html", async () => {
    const { output } = await run(SITE, { fileNames: 'directory' })
    for (const file of ['index.html', 'about/index.html', 'docs/a/index.html']) expect(existsSync(join(output, file)), file).toBe(true)
  })
})
