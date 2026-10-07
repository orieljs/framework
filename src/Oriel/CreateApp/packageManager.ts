import { spawnSync } from 'node:child_process'
import { PACKAGE_MANAGERS, type PackageManagerName } from './args'

export interface PackageManager {
  name: PackageManagerName
  /** Its version, when known (from the user agent or `<pm> --version`). */
  version?: string
}

/**
 * The package manager running this command, from npm_config_user_agent ("pnpm/10.34.5 npm/? node/v24.19.0 …").
 * Never from process.versions.bun: plain `bunx` runs the installer under Node.
 */
export function detectPackageManager(userAgent: string | undefined): PackageManager | undefined {
  const [name, version] = (userAgent?.split(' ')[0] ?? '').split('/')
  if (!name || !(PACKAGE_MANAGERS as readonly string[]).includes(name)) return undefined
  return { name: name as PackageManagerName, ...(version && /^\d/.test(version) ? { version } : {}) }
}

/** Whether `command` needs a shell on `platform`: only npm, pnpm and yarn on Windows (their .cmd shims). */
export const needsShell = (command: string, platform: NodeJS.Platform): boolean =>
  platform === 'win32' && (command === 'npm' || command === 'pnpm' || command === 'yarn')

/** `pm`'s version: the detected one when it is the same tool, else `<pm> --version` (undefined if it isn't installed). */
export function packageManagerVersion(pm: PackageManagerName, detected: PackageManager | undefined): string | undefined {
  if (detected?.name === pm && detected.version) return detected.version
  const result = needsShell(pm, process.platform)
    ? spawnSync(`${pm} --version`, { encoding: 'utf8', shell: true })
    : spawnSync(pm, ['--version'], { encoding: 'utf8' })
  const version = result.status === 0 ? result.stdout.trim() : ''
  return /^\d+\.\d+\.\d+/.test(version) ? version : undefined
}

/** The runtime that runs `oriel` in an app made with `pm`: Bun apps use `bun oriel`. */
export const runtimeFor = (pm: PackageManagerName): 'node' | 'bun' => (pm === 'bun' ? 'bun' : 'node')

/** `<pm> run <script>` as typed in a terminal (pnpm and yarn run scripts by name; `bun build` is Bun's bundler). */
export const runCommand = (pm: PackageManagerName, script: string): string =>
  pm === 'pnpm' || pm === 'yarn' ? `${pm} ${script}` : `${pm} run ${script}`

/** Whether `version` is at least `minimum` (both "major.minor.patch", pre-release tags ignored). */
export function versionAtLeast(version: string, minimum: string): boolean {
  const parts = (v: string) => v.split(/[-+]/)[0]!.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const [a, b] = [parts(version), parts(minimum)]
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}
