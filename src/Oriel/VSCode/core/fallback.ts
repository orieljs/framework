import type { IdeInfo } from './info'
import { liveNameFromPath, viewNameFromPath } from './paths'

/** Files a view or a Live component can be written in; test and declaration files aren't components (Live's componentFiles()). */
const SOURCE = /\.(tsx|ts|jsx|js|mts|mjs)$/
const NOT_A_COMPONENT = /\.(test|spec|d)\.[^.]+$/

/**
 * What the extension knows without running the app (a restricted workspace, a framework older than ide:info): view
 * and Live names from their files (paths relative to resources/views and app/Live), rule names from the installed
 * docs, env names from .env and .env.example with .env.example's values (never .env's). Live components have no
 * actions or properties, and there are no config keys, routes, commands or pages.
 */
export function fallbackInfo(input: {
  root: string
  version: string | undefined
  runtime: 'node' | 'bun'
  views: string[]
  live: string[]
  env: string | undefined
  example: string | undefined
  docs: Map<string, unknown>
}): IdeInfo {
  const slash = (path: string) => path.replace(/\\/g, '/')
  const views = input.views
    .filter((file) => SOURCE.test(file))
    .map((file) => ({ name: viewNameFromPath(file), file: `resources/views/${slash(file)}` }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const live = input.live
    .filter((file) => SOURCE.test(file) && !NOT_A_COMPONENT.test(file))
    .map((file) => ({ name: liveNameFromPath(file), file: `app/Live/${slash(file)}`, actions: [], properties: [] }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const inEnv = envEntries(input.env ?? '')
  const example = envEntries(input.example ?? '')
  const names = [...new Set([...inEnv.keys(), ...example.keys()])].sort()
  return {
    schema: 1,
    oriel: { version: input.version ?? 'unknown', runtime: input.runtime, runtimeVersion: '', environment: '', basePath: input.root },
    commands: [],
    routes: [],
    config: [],
    env: names.map((name) => ({ name, inEnv: inEnv.has(name), inExample: example.has(name), example: example.get(name) ?? null })),
    views,
    live,
    rules: [...input.docs.keys()].sort(),
    inertia: null,
  }
}

/** A dotenv file's names and values: `NAME=value`, `export NAME=value`, quotes taken off; comments skipped. */
function envEntries(text: string): Map<string, string> {
  const entries = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(line)
    if (!match) continue
    const raw = match[2]!.trim()
    const quoted = /^(['"`])([\s\S]*)\1$/.exec(raw)
    entries.set(match[1]!, quoted ? quoted[2]! : raw.split(/\s+#/)[0]!.trim())
  }
  return entries
}
