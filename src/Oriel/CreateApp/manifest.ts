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
 * - `packageManager` only for pnpm, with the version in use;
 * - Bun apps run `bun oriel` in their scripts;
 * - the install-script allow-list: pnpm's allowBuilds (pnpm-workspace.yaml, or the `pnpm` field before 10.26) and
 *   npm's allowScripts; Bun and Yarn need none (Yarn 2+ gets `nodeLinker: node-modules`);
 * - with `packagesDir`, the tarballs through the manager's overrides key (`overrides`, pnpm's overrides, or yarn's
 *   `resolutions`); direct dependencies take the same `file:` spec, which npm requires.
 */
export function prepareManifest(template: Manifest, options: ManifestOptions): PreparedManifest {
  const manifest: Manifest = { ...template, name: options.name }
  const files: Record<string, string> = {}
  const { pm, allowBuilds } = options
  const pnpmYaml = pm.name === 'pnpm' && (pm.version === undefined || versionAtLeast(pm.version, PNPM_WORKSPACE_SETTINGS))

  delete manifest.packageManager
  if (pm.name === 'pnpm' && pm.version) manifest.packageManager = `pnpm@${pm.version}`
  if (pm.name === 'bun' && manifest.scripts) {
    manifest.scripts = Object.fromEntries(Object.entries(manifest.scripts).map(([name, command]) => [name, command.replace(/\bnode oriel\b/g, 'bun oriel')]))
  }

  const overrides = options.packagesDir ? localPackages(options.packagesDir) : {}
  for (const key of ['dependencies', 'devDependencies'] as const) {
    const deps = manifest[key]
    if (!deps) continue
    manifest[key] = Object.fromEntries(Object.entries(deps).map(([name, spec]) => [name, overrides[name] ?? spec]))
  }
  const hasOverrides = Object.keys(overrides).length > 0
  const hasAllowList = Object.keys(allowBuilds).length > 0

  if (pm.name === 'npm') {
    if (hasAllowList) manifest.allowScripts = { ...allowBuilds }
    if (hasOverrides) manifest.overrides = overrides
  } else if (pm.name === 'bun') {
    if (hasOverrides) manifest.overrides = overrides
  } else if (pm.name === 'yarn') {
    if (hasOverrides) manifest.resolutions = overrides
    // Yarn 2+ defaults to Plug'n'Play, which tsx, Vite and Vitest don't resolve through.
    if (pm.version && versionAtLeast(pm.version, '2.0.0')) files['.yarnrc.yml'] = 'nodeLinker: node-modules\n'
  } else if (pnpmYaml) {
    const sections = [hasAllowList ? `allowBuilds:\n${yamlMap(allowBuilds)}` : '', hasOverrides ? `overrides:\n${yamlMap(overrides)}` : '']
    files['pnpm-workspace.yaml'] = `${sections.filter(Boolean).join('\n')}\n`
  } else {
    const allowed = Object.keys(allowBuilds).filter((name) => allowBuilds[name])
    const ignored = Object.keys(allowBuilds).filter((name) => !allowBuilds[name])
    manifest.pnpm = {
      ...(allowed.length > 0 ? { onlyBuiltDependencies: allowed } : {}),
      ...(ignored.length > 0 ? { ignoredBuiltDependencies: ignored } : {}),
      ...(hasOverrides ? { overrides } : {}),
    }
  }
  return { manifest, files }
}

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

/** A flat YAML map, two-space indented; keys that aren't plain words are quoted. */
function yamlMap(map: Readonly<Record<string, string | boolean>>): string {
  const key = (name: string) => (/^[a-z0-9][a-z0-9._-]*$/.test(name) ? name : JSON.stringify(name))
  return Object.entries(map).map(([name, value]) => `  ${key(name)}: ${JSON.stringify(value)}`).join('\n')
}
