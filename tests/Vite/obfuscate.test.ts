import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { oriel, type OrielPluginOptions } from '@orieljs/vite'
import { build, createLogger, createServer } from 'vite'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let root: string

const CSS = '.flex{display:flex}.items-center{align-items:center}.js-hook{outline:0}\n'
const APP = `import '../css/app.css'
const el = document.createElement('div')
el.className = 'flex items-center js-hook other'
el.classList.add('items-center')
export const paint = (variant) => { el.className = \`btn-\${variant}\` }
`
const SSR = `export function render() { return '<div class="flex items-center other"></div>' }\n`

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-vite-obfuscate-'))
  mkdirSync(join(root, 'resources/js'), { recursive: true })
  mkdirSync(join(root, 'resources/css'), { recursive: true })
  writeFileSync(join(root, 'resources/css/app.css'), CSS)
  writeFileSync(join(root, 'resources/js/app.js'), APP)
  writeFileSync(join(root, 'resources/js/ssr.js'), SSR)
  writeFileSync(join(root, 'resources/js/widget.js'), "document.body.className = 'flex'\n")
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const pluginOptions = (obfuscate: OrielPluginOptions['obfuscate']): OrielPluginOptions => ({
  input: ['resources/js/app.js', 'resources/js/widget.js'],
  ssr: 'resources/js/ssr.js',
  types: false,
  refresh: false,
  obfuscate,
})

/** Builds the client (or the SSR bundle) and returns what it printed as warnings. */
async function viteBuild(obfuscate: OrielPluginOptions['obfuscate'], ssr = false): Promise<string[]> {
  const warnings: string[] = []
  const logger = createLogger('warn')
  logger.warn = (message) => void warnings.push(message)
  logger.warnOnce = (message) => void warnings.push(message)
  await build({ root, configFile: false, customLogger: logger, build: ssr ? { ssr: 'resources/js/ssr.js' } : {}, plugins: [oriel(pluginOptions(obfuscate))] })
  return warnings
}

const assets = (extension: string) => readdirSync(join(root, 'public/build/assets')).filter((file) => file.endsWith(extension))
const read = (extension: string) => assets(extension).map((file) => readFileSync(join(root, 'public/build/assets', file), 'utf8')).join('\n')
const classes = () => (JSON.parse(readFileSync(join(root, 'bootstrap/cache/classes.json'), 'utf8')) as { version: number; classes: Record<string, string> })

describe('obfuscate: true', () => {
  test('renames the CSS, writes the map beside the manifest, and the JS uses the same short names', async () => {
    await viteBuild(true)
    const map = classes()
    expect(map.version).toBe(1)
    expect(Object.keys(map.classes).sort()).toEqual(['flex', 'items-center', 'js-hook'])
    const short = map.classes['items-center']!
    expect(read('.css')).not.toContain('items-center')
    expect(read('.css')).toContain(`.${short}{`)
    const js = read('.js')
    expect(js).not.toContain('items-center')
    expect(js).toContain(`${map.classes.flex} ${short} ${map.classes['js-hook']} other`)
    expect(js).not.toMatch(/@[a-z0-9]{8}\{/)
    expect(existsSync(join(root, 'public/build/manifest.json'))).toBe(true)
  }, 60_000)

  test('the map stays out of public/, where anyone could download it and read the names back', async () => {
    await viteBuild(true)
    expect(existsSync(join(root, 'bootstrap/cache/classes.json'))).toBe(true)
    const published = readdirSync(join(root, 'public'), { recursive: true }).map(String)
    expect(published.filter((file) => file.includes('classes'))).toEqual([])
  }, 60_000)

  test("turning scrambling off removes an earlier build's map, so Oriel stops renaming", async () => {
    await viteBuild(true)
    await viteBuild(false)
    expect(existsSync(join(root, 'bootstrap/cache/classes.json'))).toBe(false)
  }, 60_000)

  test('the SSR bundle uses the client build\'s short names', async () => {
    await viteBuild(true)
    await viteBuild(true, true)
    const ssr = readFileSync(join(root, 'bootstrap/ssr/ssr.mjs'), 'utf8')
    const map = classes().classes
    expect(ssr).toContain(`${map.flex} ${map['items-center']} other`)
    expect(ssr).not.toContain('items-center')
  }, 60_000)

  test("the SSR build says to build the client first when there's no map", async () => {
    await expect(viteBuild(true, true)).rejects.toThrow(/vite build/)
  }, 60_000)

  test('keep: the names listed keep their names everywhere', async () => {
    await viteBuild({ keep: ['js-hook'] })
    expect(classes().classes['js-hook']).toBeUndefined()
    expect(read('.css')).toContain('.js-hook{')
    expect(read('.js')).toContain(' js-hook other')
  }, 60_000)

  test('a class name built from pieces is listed once, with its file', async () => {
    const warnings = await viteBuild(true)
    const pieces = warnings.filter((warning) => warning.includes('btn-'))
    expect(pieces).toHaveLength(1)
    expect(pieces[0]).toContain('resources/js/app.js')
  }, 60_000)

  test("strings that read like the CSS's class names, outside any class value, are listed; other strings aren't", async () => {
    writeFileSync(join(root, 'resources/js/table.js'), "export const sizes = { sm: 'flex items-center', md: 'js-hook other' }\n")
    writeFileSync(join(root, 'resources/js/widget.js'), "import { sizes } from './table.js'\nconst look = (on) => on ? 'items-center js-hook' : 'flex'\ndocument.body.className = sizes.sm + look(1)\n")
    const printed = (await viteBuild(true)).join('\n')
    expect(printed).toContain("Scrambling can't rename these class names")
    expect(printed).toContain("resources/js/table.js:1: 'flex items-center' reads like class names")
    expect(printed).toContain("resources/js/widget.js:2: 'items-center js-hook' reads like class names")
    expect(printed).not.toContain('js-hook other')
  }, 60_000)

  /** Writes a file under the app's root, its folders included. */
  const put = (path: string, contents: string) => {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), contents)
  }
  const unseen = (printed: string[]) => printed.join('\n').split('\n').filter((line) => line.startsWith('  The class'))

  test('warns about a class list in a controller string', async () => {
    put('app/Http/Controllers/OrderController.ts', "export const show = () => ({ status: 'shipped', statusClass: 'flex items-center' })\n")
    expect(unseen(await viteBuild(true))).toEqual([
      '  The class "flex" in app/Http/Controllers/OrderController.ts:1 is renamed in the CSS but not there. Add it to obfuscate.keep in vite.config.ts.',
      '  The class "items-center" in app/Http/Controllers/OrderController.ts:1 is renamed in the CSS but not there. Add it to obfuscate.keep in vite.config.ts.',
    ])
  }, 60_000)

  test('warns about a class in an inline view script', async () => {
    put('resources/views/layout.tsx', "export default () => <html><body><script>{`\ndocument.body.classList.add('items-center')\n`}</script></body></html>\n")
    expect(unseen(await viteBuild(true))).toEqual([
      '  The class "items-center" in resources/views/layout.tsx:2 is renamed in the CSS but not there. Add it to obfuscate.keep in vite.config.ts.',
    ])
  }, 60_000)

  test('warns about a class a view builds from pieces in x-bind:class', async () => {
    put('resources/views/menu.tsx', 'export default () => <div x-bind:class="`items-${align} flex`">menu</div>\n')
    put('app/Live/Badge.tsx', 'export default () => <span x-bind:class="`other-${tone}`">!</span>\n')
    expect(unseen(await viteBuild(true))).toEqual([
      '  The classes built from "items-${…}" in resources/views/menu.tsx:1 can\'t be renamed. Add the ones it makes to obfuscate.keep in vite.config.ts.',
    ])
  }, 60_000)

  test('says nothing for a class in keep', async () => {
    put('app/Http/Controllers/OrderController.ts', "export const look = 'items-center'\n")
    expect(unseen(await viteBuild({ keep: ['items-center'] }))).toEqual([])
  }, 60_000)

  test('says nothing for single common words outside class context, view markup, or Live components', async () => {
    put('app/Models/Layout.ts', "export const display = 'flex'\nexport const routes = { home: '/', name: 'items' }\n")
    put('app/Live/Counter.tsx', "export default () => <div class=\"flex items-center\">0</div>\n")
    put('resources/views/welcome.tsx', "export default () => <main class=\"flex items-center\">Hi</main>\n")
    expect(unseen(await viteBuild(true))).toEqual([])
  }, 60_000)

  test('says nothing in the SSR build or the dev server', async () => {
    put('app/Http/Controllers/OrderController.ts', "export const look = 'flex items-center'\n")
    await viteBuild(true)
    expect(unseen(await viteBuild(true, true))).toEqual([])
    const warnings: string[] = []
    const logger = createLogger('warn')
    logger.warn = (message) => void warnings.push(message)
    const server = await createServer({ root, configFile: false, customLogger: logger, server: { port: 0 }, plugins: [oriel(pluginOptions(true))] })
    await server.close()
    expect(unseen(warnings)).toEqual([])
  }, 60_000)

  test('the SSR build lists nothing: Oriel renames the classes in the HTML the server sends', async () => {
    writeFileSync(join(root, 'resources/js/ssr.js'), "export const look = 'flex items-center'\nexport function render(v) { return { className: `btn-${v}` } }\n")
    await viteBuild(true)
    expect((await viteBuild(true, true)).filter((warning) => warning.includes('Scrambling'))).toEqual([])
  }, 60_000)

  test("a new class elsewhere changes no script's contents under the same file name", async () => {
    const scripts = () => Object.fromEntries(assets('.js').map((file) => [file, readFileSync(join(root, 'public/build/assets', file), 'utf8')]))
    await viteBuild(true)
    const before = scripts()
    writeFileSync(join(root, 'resources/css/app.css'), `${CSS}.gap-4{gap:1rem}.aaa{color:red}\n`)
    await viteBuild(true)
    const after = scripts()
    for (const [file, code] of Object.entries(after)) if (file in before) expect(code, file).toBe(before[file])
    // The widget imports no CSS, and its class kept its short name: the same file, unchanged.
    const widget = Object.keys(after).find((file) => file.startsWith('widget-'))!
    expect(before[widget]).toBe(after[widget])
    expect(after[widget]).toContain(classes().classes.flex)
  }, 60_000)
})

describe('file names follow contents', () => {
  test('turning scrambling on, or changing keep, gives the CSS a new file name', async () => {
    await viteBuild(false)
    const plain = assets('.css')
    await viteBuild(true)
    const scrambled = assets('.css')
    await viteBuild({ keep: ['flex'] })
    expect(new Set([...plain, ...scrambled, ...assets('.css')]).size).toBe(3)
  }, 60_000)

  test("a script whose class leaves the CSS gets a new file name with its new contents", async () => {
    const widget = () => assets('.js').find((file) => file.startsWith('widget-'))!
    await viteBuild(true)
    const before = widget()
    writeFileSync(join(root, 'resources/css/app.css'), '.items-center{align-items:center}\n')
    await viteBuild(true)
    expect(widget()).not.toBe(before)
    expect(readFileSync(join(root, 'public/build/assets', widget()), 'utf8')).toContain("'flex'".replaceAll("'", ''))
  }, 60_000)
})

describe('libraries', () => {
  beforeEach(() => {
    mkdirSync(join(root, 'node_modules/fancy-lib'), { recursive: true })
    writeFileSync(join(root, 'node_modules/fancy-lib/package.json'), JSON.stringify({ name: 'fancy-lib', type: 'module', main: 'index.js' }))
    // A library that draws its own markup, styled by CSS it injects (as Inertia's progress bar does), and by CSS the app imports.
    writeFileSync(join(root, 'node_modules/fancy-lib/index.js'), "export const spin = (el, size) => { el.innerHTML = '<div class=\"spinner lib-card\"></div>'; el.className = `lib-${size}` }\n")
    writeFileSync(join(root, 'node_modules/fancy-lib/style.css'), '.lib-card{border:1px solid}\n')
    writeFileSync(join(root, 'resources/css/app.css'), `${CSS}.spinner{color:red}\n`)
    writeFileSync(join(root, 'resources/js/app.js'), `${APP}import 'fancy-lib/style.css'\nimport { spin } from 'fancy-lib'\nspin(el, 'sm')\n`)
  })

  test("a library's code keeps its class names, and so do the classes its own style sheets define", async () => {
    const warnings = await viteBuild(true)
    const map = classes().classes
    expect(map.spinner).toBeDefined()
    expect(map['lib-card']).toBeUndefined()
    expect(read('.js')).toContain('class="spinner lib-card"')
    expect(read('.css')).toContain('.lib-card{')
    expect(warnings.join('\n')).not.toContain('node_modules')
  }, 60_000)
})

describe('library stylesheets @imported from the app\'s CSS', () => {
  beforeEach(() => {
    const lib = join(root, 'node_modules/fancy-lib')
    mkdirSync(lib, { recursive: true })
    writeFileSync(join(lib, 'package.json'), JSON.stringify({ name: 'fancy-lib', type: 'module', main: 'index.js', style: 'bare.css' }))
    writeFileSync(join(lib, 'index.js'), 'export {}\n')
    writeFileSync(join(lib, 'style.css'), '.lib-card{border:1px solid}\n')
    writeFileSync(join(lib, 'a.css'), "@import './b.css';\n.lib-a{color:red}\n")
    writeFileSync(join(lib, 'b.css'), '.lib-deep{color:blue}\n')
    writeFileSync(join(lib, 'bare.css'), '.lib-bare{color:green}\n')
    writeFileSync(join(root, 'resources/js/app.js'), `import '../css/app.css'\nconst el = document.createElement('div')\nel.className = 'card lib-card'\n`)
  })

  const appCss = (imports: string) => writeFileSync(join(root, 'resources/css/app.css'), `${imports}\n.card{color:red}\n`)

  test("a library stylesheet @imported from the app's CSS keeps its class names", async () => {
    appCss("@import 'fancy-lib/style.css';")

    await viteBuild(true)

    const map = classes().classes
    expect(map['lib-card']).toBeUndefined()
    expect(map.card).toBeDefined()
    expect(read('.css')).toContain('.lib-card{')
    expect(read('.css')).not.toContain('.card{')
    expect(read('.js')).toContain(`${map.card} lib-card`)
  }, 60_000)

  test('url(), layer() and nested imports keep their names too', async () => {
    appCss('@import url("fancy-lib/a.css") layer(lib);')

    await viteBuild(true)

    const map = classes().classes
    expect(map['lib-a']).toBeUndefined()
    expect(map['lib-deep']).toBeUndefined()
    expect(read('.css')).toContain('.lib-a{')
    expect(read('.css')).toContain('.lib-deep{')
  }, 60_000)

  test('a package imported by name, through its style field, keeps its names', async () => {
    appCss("@import 'fancy-lib';")

    await viteBuild(true)

    expect(classes().classes['lib-bare']).toBeUndefined()
    expect(read('.css')).toContain('.lib-bare{')
  }, 60_000)

  test("a library reached through the app's own imported file keeps its names", async () => {
    writeFileSync(join(root, 'resources/css/parts.css'), "@import 'fancy-lib/style.css';\n.part{color:red}\n")
    appCss("@import './parts.css';")

    await viteBuild(true)

    const map = classes().classes
    expect(map['lib-card']).toBeUndefined()
    expect(map.part).toBeDefined()
  }, 60_000)

  test("the app's own @imported file is still renamed", async () => {
    writeFileSync(join(root, 'resources/css/parts.css'), '.part{color:blue}\n')
    appCss("@import './parts.css';")

    await viteBuild(true)

    const map = classes().classes
    expect(map.part).toBeDefined()
    expect(read('.css')).not.toContain('.part{')
    expect(read('.css')).toContain(`.${map.part}{`)
  }, 60_000)

  test('a stylesheet that is not there is left for Vite to report', async () => {
    appCss("@import 'https://example.com/remote.css';")

    await viteBuild(true)

    expect(classes().classes.card).toBeDefined()
  }, 60_000)
})

describe('without obfuscate', () => {
  test('obfuscate: false (the default) changes nothing and writes no map', async () => {
    await viteBuild(false)
    expect(read('.css')).toContain('items-center')
    expect(read('.js')).toContain('items-center')
    expect(existsSync(join(root, 'bootstrap/cache/classes.json'))).toBe(false)
  }, 60_000)

  test('the dev server serves the names as written', async () => {
    const server = await createServer({ root, configFile: false, logLevel: 'silent', server: { port: 0 }, plugins: [oriel(pluginOptions(true))] })
    try {
      const result = await server.transformRequest('/resources/js/app.js')
      expect(result?.code).toContain('flex items-center js-hook other')
      expect(result?.code).not.toMatch(/@[a-z0-9]{8}\{/)
    } finally {
      await server.close()
    }
  }, 60_000)
})
