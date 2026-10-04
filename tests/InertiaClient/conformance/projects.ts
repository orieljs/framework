import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defaultServerConditions, type Alias } from 'vite'

/**
 * The resolve conditions of every adapter project: the monorepo's (Oriel sources, Node builds). Never 'browser':
 * the Oriel server runs in the same process, and 'browser' would give its dependencies (@aws-sdk/*) their
 * browser builds. Packages that must be the browser build (svelte, solid-js) are aliased with browserBuilds().
 */
export const conditions = ['oriel-source', ...defaultServerConditions.filter((c) => c !== 'module')]

type ExportEntry = string | { [condition: string]: ExportEntry } | null

/** The file an export entry picks under the browser conditions. */
function pick(entry: ExportEntry, wanted: string[]): string | undefined {
  if (typeof entry === 'string') return entry
  if (entry === null) return undefined
  for (const [condition, value] of Object.entries(entry)) {
    if (condition === 'types') continue
    if (wanted.includes(condition) || condition === 'default') {
      const found = pick(value, wanted)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** Aliases a package's entry points (`svelte`, `svelte/store`, …) to their browser builds. */
export function browserBuilds(name: string, from: string = import.meta.dirname): Alias[] {
  const manifest = createRequire(join(from, 'noop.js')).resolve(`${name}/package.json`)
  const root = dirname(manifest)
  const exportsMap = (JSON.parse(readFileSync(manifest, 'utf8')) as { exports: Record<string, ExportEntry> }).exports
  const aliases: Alias[] = []
  for (const [subpath, entry] of Object.entries(exportsMap)) {
    if (!subpath.startsWith('.') || subpath.includes('*') || subpath.endsWith('.json')) continue
    const browser = pick(entry, ['browser', 'import'])
    const server = pick(entry, ['node', 'import'])
    if (browser === undefined || browser === server) continue
    const specifier = name + subpath.slice(1)
    aliases.push({ find: new RegExp(`^${specifier.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`), replacement: join(root, browser) })
  }
  return aliases
}
