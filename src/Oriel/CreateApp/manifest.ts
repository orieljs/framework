import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Manifest } from './compose'
import { versionAtLeast, type PackageManager } from './packageManager'

/** pnpm reads allowBuilds and overrides from pnpm-workspace.yaml from this version on (pnpm 11 and 12 only there). */
export const PNPM_WORKSPACE_SETTINGS = '10.26.0'

export interface ManifestOptions {
  /** The app's package name (validated). */
  name: string
  pm: PackageManager
  /** Which dependencies may run install scripts (the kit's layer.json lists, merged). */
  allowBuilds: Readonly<Record<string, boolean>>
  /** Peer dependencies that take the app's own version of a package (the kit's layer.json `acceptPeers`, merged). */
  acceptPeers?: Readonly<Record<string, readonly string[]>>
  /** ORIEL_PACKAGES_DIR: every @orieljs/* dependency comes from a tarball in this folder (the kit matrix only). */
  packagesDir?: string
}

export interface PreparedManifest {
  manifest: Manifest
  /** Extra files to write next to package.json (pnpm-workspace.yaml), by name. */
  files: Record<string, string>
}

/**
 * The generated app's package.json for its package manager:
 * - `packageManager` for pnpm and Yarn 2+, with the version in use (corepack picks Yarn 1 without it);
 * - Bun apps run `bun oriel` in their scripts;
 * - the install-script allow-list: pnpm's allowBuilds (pnpm-workspace.yaml, or the `pnpm` field before 10.26) and
 *   npm's allowScripts; Bun and Yarn need none (Yarn 2+ gets `nodeLinker: node-modules`);
 * - with `packagesDir`, the tarballs through the manager's overrides key (`overrides`, pnpm's overrides, or yarn's
 *   `resolutions`); direct dependencies take the same `file:` spec, which npm requires;
 * - the accepted peers: pnpm's peerDependencyRules.allowedVersions (pnpm warns otherwise) and npm overrides that
 *   point the peer at the app's dependency (npm refuses to install otherwise); Bun and Yarn need none.
 */
export function prepareManifest(template: Manifest, options: ManifestOptions): PreparedManifest {
  const manifest: Manifest = { ...template, name: options.name }
  const files: Record<string, string> = {}
  const { pm, allowBuilds } = options
  const pnpmYaml = pm.name === 'pnpm' && (pm.version === undefined || versionAtLeast(pm.version, PNPM_WORKSPACE_SETTINGS))

  delete manifest.packageManager
  if (pm.name === 'pnpm' && pm.version) manifest.packageManager = `pnpm@${pm.version}`
  if (pm.name === 'yarn' && pm.version && versionAtLeast(pm.version, '2.0.0')) manifest.packageManager = `yarn@${pm.version}`
  // Bun has SQLite built in, so its apps don't install better-sqlite3.
  if (pm.name === 'bun' && manifest.dependencies?.['better-sqlite3'] !== undefined) {
    const { 'better-sqlite3': _sqlite, ...dependencies } = manifest.dependencies
    manifest.dependencies = dependencies
  }
  if (pm.name === 'bun' && manifest.scripts) {
    // Vitest's own command starts Node; `bun --bun` keeps the tests on Bun, whose SQLite needs no driver.
    manifest.scripts = Object.fromEntries(Object.entries(manifest.scripts).map(([name, command]) => [name, command.replace(/^vitest\b/, 'bun --bun vitest').replace(/\bnode oriel\b/g, 'bun oriel')]))
  }

  const overrides = options.packagesDir ? localPackages(options.packagesDir) : {}
  for (const key of ['dependencies', 'devDependencies'] as const) {
    const deps = manifest[key]
    if (!deps) continue
    manifest[key] = Object.fromEntries(Object.entries(deps).map(([name, spec]) => [name, overrides[name] ?? spec]))
  }
  const hasOverrides = Object.keys(overrides).length > 0
  const hasAllowList = Object.keys(allowBuilds).length > 0
  const peers = acceptedPeers(manifest, options.acceptPeers ?? {})

  if (pm.name === 'npm') {
    if (hasAllowList) manifest.allowScripts = { ...allowBuilds }
    const npmPeers: Record<string, Record<string, string>> = {}
    for (const { dependent, peer } of peers) (npmPeers[dependent] ??= {})[peer] = `$${peer}`
    if (hasOverrides || peers.length > 0) manifest.overrides = { ...npmPeers, ...overrides }
  } else if (pm.name === 'bun') {
    if (hasOverrides) manifest.overrides = overrides
  } else if (pm.name === 'yarn') {
    if (hasOverrides) manifest.resolutions = overrides
    // Yarn 2+ defaults to Plug'n'Play, which tsx, Vite and Vitest don't resolve through. Classic Yarn never reads
    // .yarnrc.yml, so an unknown version gets it too.
    if (pm.version === undefined || versionAtLeast(pm.version, '2.0.0')) files['.yarnrc.yml'] = 'nodeLinker: node-modules\n'
  } else if (pnpmYaml) {
    const sections = [
      hasAllowList ? `allowBuilds:\n${yamlMap(allowBuilds)}` : '',
      hasOverrides ? `overrides:\n${yamlMap(overrides)}` : '',
      peers.length > 0 ? `peerDependencyRules:\n  allowedVersions:\n${yamlMap(allowedVersions(peers), '    ')}` : '',
    ]
    files['pnpm-workspace.yaml'] = `${sections.filter(Boolean).join('\n')}\n`
  } else {
    const allowed = Object.keys(allowBuilds).filter((name) => allowBuilds[name])
    const ignored = Object.keys(allowBuilds).filter((name) => !allowBuilds[name])
    manifest.pnpm = {
      ...(allowed.length > 0 ? { onlyBuiltDependencies: allowed } : {}),
      ...(ignored.length > 0 ? { ignoredBuiltDependencies: ignored } : {}),
      ...(hasOverrides ? { overrides } : {}),
      ...(peers.length > 0 ? { peerDependencyRules: { allowedVersions: allowedVersions(peers) } } : {}),
    }
  }
  return { manifest, files }
}

interface AcceptedPeer {
  /** The package with the peer dependency (`@angular/build`). */
  dependent: string
  /** The peer (`vitest`). */
  peer: string
  /** The app's own version of the peer (`5.0.1`). */
  version: string
}

/** The accepted peers the app itself depends on, with its version of each. */
function acceptedPeers(manifest: Manifest, acceptPeers: Readonly<Record<string, readonly string[]>>): AcceptedPeer[] {
  return Object.entries(acceptPeers).flatMap(([dependent, names]) =>
    names.flatMap((peer) => {
      const version = manifest.dependencies?.[peer] ?? manifest.devDependencies?.[peer]
      return version === undefined ? [] : [{ dependent, peer, version }]
    }),
  )
}

/** pnpm's selectors: `"@angular/build>vitest": "5.0.1"`. */
const allowedVersions = (peers: readonly AcceptedPeer[]): Record<string, string> =>
  Object.fromEntries(peers.map(({ dependent, peer, version }) => [`${dependent}>${peer}`, version]))

/**
 * `@orieljs/<name>` → `file:<dir>/orieljs-<name>-<version>.tgz` for every tarball `pnpm pack` wrote into `dir` (the
 * last in name order if a package has several; scripts/pack-local.mjs empties the folder first).
 */
export function localPackages(dir: string): Record<string, string> {
  const folder = resolve(dir)
  if (!existsSync(folder)) throw new Error(`ORIEL_PACKAGES_DIR: ${folder} does not exist.`)
  const packages: Record<string, string> = {}
  for (const file of readdirSync(folder).sort()) {
    const match = /^orieljs-(.+?)-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.tgz$/.exec(file)
    if (match) packages[`@orieljs/${match[1]}`] = `file:${join(folder, file)}`
  }
  if (Object.keys(packages).length === 0) throw new Error(`ORIEL_PACKAGES_DIR: no @orieljs tarballs in ${folder}.`)
  return packages
}

/** Plain words YAML reads as something other than a string. */
const YAML_WORDS = /^(?:true|false|yes|no|on|off|y|n|null|~)$/i

/** A flat YAML map, indented by `indent` (two spaces); keys that aren't plain words, or are YAML's words, are quoted. */
function yamlMap(map: Readonly<Record<string, string | boolean>>, indent = '  '): string {
  const key = (name: string) => (/^[a-z0-9][a-z0-9._-]*$/.test(name) && !YAML_WORDS.test(name) ? name : JSON.stringify(name))
  return Object.entries(map).map(([name, value]) => `${indent}${key(name)}: ${JSON.stringify(value)}`).join('\n')
}
