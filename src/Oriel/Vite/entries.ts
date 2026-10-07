import { existsSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

/** Where `oriel route:types` writes the browser's route table (config inertia.types.routes). */
export const ROUTES_MODULE = 'resources/js/oriel/routes.ts'

/** Script entries: a stylesheet input (resources/css/app.css) is never one. */
const SCRIPT = /\.[cm]?[jt]sx?$/

/** Where @inertiajs/vite looks for the SSR entry when none is given (its own list, in its order). */
export const SSR_ENTRY_CANDIDATES = [
  'resources/js/ssr.ts',
  'resources/js/ssr.tsx',
  'resources/js/ssr.js',
  'resources/js/ssr.jsx',
  'src/ssr.ts',
  'src/ssr.tsx',
  'src/ssr.js',
  'src/ssr.jsx',
  'resources/js/app.ts',
  'resources/js/app.tsx',
  'resources/js/app.js',
  'resources/js/app.jsx',
  'src/app.ts',
  'src/app.tsx',
  'src/app.js',
  'src/app.jsx',
]

export interface EntriesOptions {
  /** oriel()'s `input`: the scripts among them are the client entries. */
  input: string | string[]
  /** The SSR entry (oriel()'s `ssr`): a path, false for none, undefined to find it like @inertiajs/vite. */
  ssr: string | false | undefined
  /** The generated route module, relative to the root (default resources/js/oriel/routes.ts). */
  routes?: string
}

/**
 * The Inertia entries, after every other plugin:
 * - the client entries and the SSR entry import the generated route module first, so route() works in the browser and
 *   during SSR without an import in the app (nothing is added before `oriel route:types` has written it);
 * - an SSR build fails when its entry doesn't start the SSR server (createInertiaApp() not a statement of its own, so
 *   @inertiajs/vite couldn't wrap it), instead of producing a bundle that exits without serving.
 */
export function entriesPlugin(options: EntriesOptions): Plugin {
  let ssrBuild = false
  let ssrEntry: string | undefined
  let entries = new Set<string>()
  let routes = ''

  return {
    name: 'oriel:entries',
    enforce: 'post',
    configResolved(config) {
      ssrBuild = Boolean(config.build.ssr)
      const entry = options.ssr === false ? undefined : (options.ssr ?? SSR_ENTRY_CANDIDATES.find((path) => existsSync(resolve(config.root, path))))
      ssrEntry = entry === undefined ? undefined : resolve(config.root, entry)
      const scripts = [options.input].flat().filter((path) => SCRIPT.test(path))
      entries = new Set([...scripts.map((path) => resolve(config.root, path)), ...(ssrEntry === undefined ? [] : [ssrEntry])])
      routes = resolve(config.root, options.routes ?? ROUTES_MODULE)
    },
    transform(code, id) {
      const file = id.split('?')[0]!
      if (!entries.has(file)) return undefined
      if (ssrBuild && file === ssrEntry && !/\bcreateServer\s*\(/.test(code)) {
        this.error(
          `The SSR entry ${file} doesn't start the SSR server, so its bundle would exit without serving. Call ` +
            'createInertiaApp(...) as a statement of its own (not `export default createInertiaApp(...)` or ' +
            '`const app = createInertiaApp(...)`): @orieljs/vite then wraps it in the SSR server.',
        )
      }
      if (!existsSync(routes)) return undefined
      const path = relative(dirname(file), routes).split(sep).join('/')
      // On the entry's first line: its other lines keep their positions, so the source map from earlier plugins holds.
      return { code: `import ${JSON.stringify(path.startsWith('.') ? path : `./${path}`)};${code}`, map: null }
    },
  }
}
