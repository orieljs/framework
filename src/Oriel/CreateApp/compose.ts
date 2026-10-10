// Composes a starter kit from its template layers (base, then web, inertia, react, ...). Imports only node:*, so the
// build script and scripts/kit.mjs load it directly (Node strips the types).
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

/** One file of a composed app. */
export interface TreeFile {
  contents: Buffer
  /** File mode bits (0o755 keeps `oriel` executable). */
  mode: number
}

/** A composed app: POSIX path relative to the app root → file. */
export type Tree = Map<string, TreeFile>

/** `templates/<layer>/layer.json`: never copied into the app. */
export interface LayerManifest {
  /** Paths (files or folders) from earlier layers to delete, e.g. "routes/web.ts". */
  remove?: string[]
  /**
   * Dependencies that may (true) or may not (false) run install scripts: pnpm's allowBuilds and npm's allowScripts in
   * the generated app. Each layer adds to the earlier layers' list; a later layer wins on a name.
   */
  allowBuilds?: Record<string, boolean>
  /**
   * Peer dependencies that take the app's own version of a package outside their range: `{ "@angular/build":
   * ["vitest"] }` (@angular/build 21 asks for vitest 4, the app runs vitest 5). The installer writes pnpm's
   * peerDependencyRules or npm's overrides for them. Each layer adds its packages to the earlier layers' map; a later
   * layer's list replaces an earlier layer's list for the same package.
   */
  acceptPeers?: Record<string, string[]>
}

/** The package.json fields the composition touches. */
export interface Manifest {
  name?: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  [key: string]: unknown
}

export interface ComposeOptions {
  /** The folder with one folder per layer (src/Oriel/CreateApp/templates). */
  templates: string
  /** Layer names, applied in order. */
  layers: readonly string[]
  /** Exact versions for "catalog:" entries: the monorepo root devDependencies. */
  catalog: Readonly<Record<string, string>>
  /** Written for "{{version}}": the version every @orieljs/* package shares. */
  version: string
}

export class ComposeError extends Error {
  override name = 'ComposeError'
}

export interface BuildKitsOptions {
  templates: string
  /** The output folder (dist/kits): emptied, then one folder per kit and kits.json. */
  out: string
  /** Kit name → its layers, in order. */
  kits: Readonly<Record<string, readonly string[]>>
  catalog: Readonly<Record<string, string>>
  version: string
}

/** The maps package.json fragments merge key by key (a later layer's entry wins). */
const MERGED = ['scripts', 'dependencies', 'devDependencies'] as const
const SORTED = ['dependencies', 'devDependencies'] as const

/** Every file under `dir`, as POSIX paths relative to it. */
export function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((path) => statSync(join(dir, path)).isFile())
    .map((path) => path.split(sep).join('/'))
    .sort()
}

/** Reads a folder into a tree. */
export function readTree(dir: string): Tree {
  const tree: Tree = new Map()
  for (const path of listFiles(dir)) {
    const file = join(dir, path)
    tree.set(path, { contents: readFileSync(file), mode: statSync(file).mode & 0o777 })
  }
  return tree
}

/** Writes a tree into `dir` (created if missing). Existing files with the same paths are replaced. */
export function writeTree(tree: Tree, dir: string): void {
  for (const [path, file] of tree) {
    const target = join(dir, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, file.contents)
    chmodSync(target, file.mode)
  }
}

/** A later layer's package.json fragment over an earlier manifest: scripts and dependencies merge, other keys replace. */
export function mergeManifests(base: Manifest, fragment: Manifest): Manifest {
  const merged: Manifest = { ...base }
  for (const [key, value] of Object.entries(fragment)) {
    merged[key] = (MERGED as readonly string[]).includes(key) ? { ...(base[key] as object | undefined), ...(value as object) } : value
  }
  return merged
}

/** Concatenates .gitignore lines, keeping the first of each duplicate (and no blank-line runs). */
export function mergeGitignore(base: string, addition: string): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const line of `${base.trimEnd()}\n${addition}`.split('\n').map((l) => l.trimEnd())) {
    if (line === '' ? lines.at(-1) === '' : seen.has(line)) continue
    seen.add(line)
    lines.push(line)
  }
  return `${lines.join('\n').trim()}\n`
}

/** Fills "catalog:" from the catalog and "{{version}}" from the version, and sorts the dependency maps. */
export function fillVersions(manifest: Manifest, catalog: Readonly<Record<string, string>>, version: string): Manifest {
  const filled: Manifest = { ...manifest }
  for (const key of SORTED) {
    const deps = manifest[key]
    if (!deps) continue
    const entries = Object.entries(deps).map(([name, spec]): [string, string] => {
      if (spec === 'catalog:') {
        const pinned = catalog[name]
        if (pinned === undefined) throw new ComposeError(`"${name}" is written "catalog:" but the monorepo root does not pin it.`)
        if (pinned.startsWith('workspace:')) throw new ComposeError(`"${name}" is a workspace package: write "^{{version}}" instead of "catalog:".`)
        return [name, pinned]
      }
      return [name, spec.replaceAll('{{version}}', version)]
    })
    filled[key] = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)))
  }
  return filled
}

const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
const parse = <T>(file: TreeFile, what: string): T => {
  try {
    return JSON.parse(file.contents.toString('utf8')) as T
  } catch (error) {
    throw new ComposeError(`${what} is not valid JSON: ${(error as Error).message}`)
  }
}

/** Composes the layers in order (D3): replace, package.json merge, root _gitignore concatenation, layer.json removals. */
export function composeKit(options: ComposeOptions): Tree {
  const tree: Tree = new Map()
  for (const layer of options.layers) {
    const dir = join(options.templates, layer)
    if (!existsSync(dir)) throw new ComposeError(`Unknown layer "${layer}" (no ${relative(process.cwd(), dir)}).`)
    const files = readTree(dir)
    const manifest = files.get('layer.json')
    for (const path of manifest ? (parse<LayerManifest>(manifest, `${layer}/layer.json`).remove ?? []) : []) {
      const matches = [...tree.keys()].filter((p) => p === path || p.startsWith(`${path.replace(/\/$/, '')}/`))
      if (matches.length === 0) throw new ComposeError(`Layer "${layer}" removes "${path}", which no earlier layer has.`)
      for (const match of matches) tree.delete(match)
    }
    for (const [path, file] of files) {
      if (path === 'layer.json') continue
      const existing = tree.get(path)
      if (path === 'package.json' && existing) {
        const merged = mergeManifests(parse(existing, 'package.json'), parse(file, `${layer}/package.json`))
        tree.set(path, { contents: json(merged), mode: existing.mode })
      } else if (path === '_gitignore' && existing) {
        tree.set(path, { contents: Buffer.from(mergeGitignore(existing.contents.toString('utf8'), file.contents.toString('utf8'))), mode: existing.mode })
      } else {
        tree.set(path, file)
      }
    }
  }
  const manifest = tree.get('package.json')
  if (!manifest) throw new ComposeError('No layer provides package.json.')
  tree.set('package.json', { contents: json(fillVersions(parse(manifest, 'package.json'), options.catalog, options.version)), mode: manifest.mode })
  return tree
}

/** The kit's install-script allow-list: every layer's layer.json `allowBuilds`, merged in order. */
export function kitAllowBuilds(templates: string, layers: readonly string[]): Record<string, boolean> {
  const allowBuilds: Record<string, boolean> = {}
  for (const layer of layers) {
    const file = join(templates, layer, 'layer.json')
    if (!existsSync(file)) continue
    const manifest = parse<LayerManifest>({ contents: readFileSync(file), mode: 0o644 }, `${layer}/layer.json`)
    Object.assign(allowBuilds, manifest.allowBuilds)
  }
  return allowBuilds
}

/** The kit's accepted peers: every layer's layer.json `acceptPeers`, merged in order. */
export function kitAcceptPeers(templates: string, layers: readonly string[]): Record<string, string[]> {
  const acceptPeers: Record<string, string[]> = {}
  for (const layer of layers) {
    const file = join(templates, layer, 'layer.json')
    if (!existsSync(file)) continue
    const manifest = parse<LayerManifest>({ contents: readFileSync(file), mode: 0o644 }, `${layer}/layer.json`)
    Object.assign(acceptPeers, manifest.acceptPeers)
  }
  return acceptPeers
}

/** Composes every kit into `out/<kit>/` and writes `out/kits.json` ({ "<kit>": { "allowBuilds": {...}, "acceptPeers": {...} } }). */
export function buildKits(options: BuildKitsOptions): void {
  rmSync(options.out, { recursive: true, force: true })
  const metadata: Record<string, { allowBuilds: Record<string, boolean>; acceptPeers: Record<string, string[]> }> = {}
  for (const [kit, layers] of Object.entries(options.kits)) {
    writeTree(composeKit({ templates: options.templates, layers, catalog: options.catalog, version: options.version }), join(options.out, kit))
    metadata[kit] = { allowBuilds: kitAllowBuilds(options.templates, layers), acceptPeers: kitAcceptPeers(options.templates, layers) }
  }
  writeFileSync(join(options.out, 'kits.json'), json(metadata))
}
