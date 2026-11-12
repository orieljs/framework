import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { buildClassMap, classNamesInCss, markClassNames, markPattern, markReplacement, replaceCssClasses, suspectWarnings, unescapeCssName, type AstNode, type Suspect } from '@orieljs/obfuscate'
import MagicString from 'magic-string'
import { createIdResolver, isCSSRequest, type Plugin, type ResolvedConfig } from 'vite'
import { findUnseenClasses } from './unseenClasses'

export interface ObfuscateOptions {
  /** Class names that keep their names: the ones scripts build from pieces, or read from outside the build. */
  keep?: string[]
}

/**
 * The class map a client build writes, and the SSR build and Oriel read: in bootstrap/cache, out of public/, where
 * anyone could download it and read the names back.
 */
export const CLASS_MAP_FILE = 'bootstrap/cache/classes.json'

interface ClassMapFile {
  version: 1
  classes: Record<string, string>
}

/** Bumped when the short names a build gives change, so the built files get new names too. */
const VERSION = 1
const CSS_MODULE = /\.module\.\w+(\?|$)/
/** A library's code and style sheets keep their class names: its scripts and its CSS (imported or injected) agree. */
const LIBRARY = /[\\/]node_modules[\\/]/
/** An @import in a style sheet: its specifier, quoted or in url(). */
const CSS_IMPORT = /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1[^;]*;/g
/** An @import of an address, which stays an @import: nothing to read. */
const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

/**
 * Scrambles class names in production builds. As Vite compiles each of the app's style sheets, its class names are
 * gathered and its selectors marked; as it compiles each of the app's scripts, the class names in class positions
 * are marked. Once the build renders, the scripts' marks become short names (before their file names are hashed),
 * then the style sheets' (whose file names were hashed with the marks, which differ with the settings), and the map
 * is written to bootstrap/cache/classes.json for the SSR build and for Oriel, which renames the classes in the HTML
 * it sends. CSS modules' names (hashed already) and libraries' code and style sheets keep their names. `vite` (the
 * dev server) changes nothing.
 */
export function obfuscatePlugins(options: ObfuscateOptions): Plugin[] {
  const keep = [...new Set(options.keep ?? [])].sort()
  // The same for the same settings, so a style sheet's marked text (and so its hashed file name) is too.
  const nonce = `o${createHash('sha256').update(JSON.stringify([VERSION, keep])).digest('hex').slice(0, 7)}`
  const scriptMarks = markPattern(nonce)
  const styleMarks = new RegExp(`${nonce}_([0-9a-f]+)`, 'g')
  const cssNames = new Set<string>()
  /** Names that keep theirs: CSS modules' and libraries'. */
  const keptNames = new Set<string>()
  const warnings = new Set<string>()
  /** Strings that read like class names outside any class value: listed once the map shows the CSS renames them. */
  const suspects: Suspect[] = []
  let config: ResolvedConfig
  let ssr = false
  let map: Record<string, string> = {}
  let resolveCssImport: ReturnType<typeof createIdResolver> | undefined

  /** Both kinds of mark in a file's text, swapped for short names (or the names as written). */
  const unmark = (code: string): MagicString | undefined => {
    if (!code.includes(nonce)) return undefined
    const s = new MagicString(code)
    for (const match of code.matchAll(scriptMarks)) s.overwrite(match.index, match.index + match[0].length, markReplacement(match[1]!, map))
    for (const match of code.matchAll(styleMarks)) {
      const raw = Buffer.from(match[1]!, 'hex').toString('utf8')
      s.overwrite(match.index, match.index + match[0].length, map[unescapeCssName(raw)] ?? raw)
    }
    return s
  }

  return [
    {
      // Before Vite (or Tailwind) inlines a style sheet's @imports, when what came from a library can still be told apart.
      name: 'oriel:obfuscate-css-imports',
      apply: 'build',
      enforce: 'pre',
      async transform(code, id) {
        if (!isCSSRequest(id) || CSS_MODULE.test(id) || LIBRARY.test(id)) return
        // The options Vite's own CSS plugin resolves @imports with, so `@import 'pkg'` finds its `style` field.
        const resolve = (resolveCssImport ??= createIdResolver(config, {
          extensions: ['.css'],
          mainFields: ['style'],
          conditions: ['style'],
          tryIndex: false,
          preferRelative: true,
        }))
        const seen = new Set<string>()
        const visit = async (css: string, importer: string, inLibrary: boolean): Promise<void> => {
          for (const [, , specifier] of css.matchAll(CSS_IMPORT)) {
            if (REMOTE.test(specifier!)) continue
            const file = (await resolve(this.environment, specifier!, importer))?.split('?')[0]
            if (file === undefined || seen.has(file) || !existsSync(file)) continue
            seen.add(file)
            const source = readFileSync(file, 'utf8')
            const library = inLibrary || LIBRARY.test(file)
            if (library) for (const name of classNamesInCss(source.replace(CSS_IMPORT, ''))) keptNames.add(name)
            await visit(source, file, library)
          }
        }
        const file = id.split('?')[0]!
        // From the file, as an earlier plugin may have inlined the imports in `code` already.
        await visit(existsSync(file) ? readFileSync(file, 'utf8') : code, file, false)
      },
    },
    {
      // In the normal order: after Vite compiles a style sheet, before it becomes a JavaScript module.
      name: 'oriel:obfuscate-css',
      apply: 'build',
      transform(code, id) {
        if (!isCSSRequest(id)) return
        if (CSS_MODULE.test(id) || LIBRARY.test(id)) {
          for (const name of classNamesInCss(code)) keptNames.add(name)
          return
        }
        for (const name of classNamesInCss(code)) cssNames.add(name)
        const marked = replaceCssClasses(code, (raw) => `${nonce}_${Buffer.from(raw, 'utf8').toString('hex')}`)
        return marked === code ? undefined : { code: marked, map: null }
      },
    },
    {
      name: 'oriel:obfuscate',
      apply: 'build',
      enforce: 'post',
      configResolved(resolved) {
        config = resolved
        ssr = Boolean(resolved.build.ssr)
      },
      buildStart() {
        cssNames.clear()
        keptNames.clear()
        warnings.clear()
        suspects.length = 0
      },
      transform(code, id) {
        if (isCSSRequest(id) || id.includes('\0') || LIBRARY.test(id)) return
        const file = relative(config.root, id.split('?')[0]!)
        let marked: ReturnType<typeof markClassNames>
        try {
          marked = markClassNames(code, (source) => this.parse(source) as unknown as AstNode, { file, nonce })
        } catch {
          return // Not JavaScript Vite can parse (another plugin's business): nothing to mark.
        }
        for (const warning of marked.warnings) warnings.add(warning)
        suspects.push(...marked.suspects)
        if (marked.edits.length === 0) return
        const s = new MagicString(code)
        for (const edit of marked.edits) s.overwrite(edit.start, edit.end, edit.text)
        return { code: s.toString(), map: s.generateMap({ hires: true, source: id }) }
      },
      renderStart() {
        if (!ssr) {
          map = buildClassMap([...cssNames], [...keep, ...keptNames])
          return
        }
        const file = join(config.root, CLASS_MAP_FILE)
        if (!existsSync(file)) {
          this.error(`The client build's class map (${relative(config.root, file)}) is missing: run \`vite build\` before \`vite build --ssr\`.`)
        }
        map = (JSON.parse(readFileSync(file, 'utf8')) as ClassMapFile).classes
      },
      renderChunk(code, chunk) {
        const s = unmark(code)
        if (s === undefined) return null
        const out = s.toString()
        if (out.includes(nonce)) this.error(`Class names in ${chunk.fileName} couldn't be renamed: a mark was cut apart.`)
        return { code: out, map: s.generateMap({ hires: true }) }
      },
      writeBundle() {
        if (ssr) return
        const file = join(config.root, CLASS_MAP_FILE)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, `${JSON.stringify({ version: 1, classes: map } satisfies ClassMapFile, null, 2)}\n`)
      },
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          for (const output of Object.values(bundle)) {
            if (output.type !== 'asset' || !output.fileName.endsWith('.css')) continue
            const css = typeof output.source === 'string' ? output.source : new TextDecoder().decode(output.source)
            output.source = unmark(css)?.toString() ?? css
          }
          // The client build lists what it couldn't rename: the browser's own rendering is what loses its styles. The SSR
          // build's misses don't (Oriel renames the classes in the HTML the server sends), and it would list the rest twice.
          const listed = ssr ? new Set<string>() : new Set([...warnings, ...suspectWarnings(suspects, map)])
          if (listed.size > 0) {
            config.logger.warn(
              `\nScrambling can't rename these class names, so they'd lose their styles. Write each whole name where a class goes (a class or className value, clsx or cn), or keep them with obfuscate: { keep: [...] }:\n${[...listed].map((warning) => `  ${warning}`).join('\n')}`,
            )
          }
          // Outside the bundle: the server's strings (Inertia props) and the views' inline scripts reach the browser as
          // written. The client build reads them once, with the map it has just made.
          const unseen = ssr ? [] : findUnseenClasses(config.root, map)
          if (unseen.length > 0) {
            config.logger.warn(
              `\nThese class names reach the browser where scrambling can't rename them:\n${unseen
                .map(({ name, file, line, piece }) =>
                  piece
                    ? `  The classes built from "${piece === 'suffix' ? `\${…}${name}` : `${name}\${…}`}" in ${file}:${line} can't be renamed. Add the ones it makes to obfuscate.keep in vite.config.ts.`
                    : `  The class "${name}" in ${file}:${line} is renamed in the CSS but not there. Add it to obfuscate.keep in vite.config.ts.`,
                )
                .join('\n')}`,
            )
          }
        },
      },
    },
  ]
}

/**
 * Without `obfuscate`, a client build removes an earlier build's class map: Vite empties public/build each build, but
 * the map lives in bootstrap/cache, and Oriel would go on renaming the HTML for CSS that keeps its names.
 */
export function classMapRemover(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'oriel:obfuscate-off',
    apply: 'build',
    configResolved(resolved) {
      config = resolved
    },
    writeBundle() {
      if (!config.build.ssr) rmSync(join(config.root, CLASS_MAP_FILE), { force: true })
    },
  }
}
