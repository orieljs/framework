import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** A driver the app hasn't installed: says which package, what wants it, and the command for the app's package manager. */
export class MissingPackageError extends Error {
  override readonly name = 'MissingPackageError'

  constructor(
    readonly packageName: string,
    readonly neededFor: string,
    readonly command: string,
  ) {
    super(`${neededFor} needs the ${packageName} package. Install it with: ${command}`)
  }
}

const ADD: Readonly<Record<string, string>> = { pnpm: 'pnpm add', yarn: 'yarn add', bun: 'bun add', npm: 'npm install' }
const LOCKFILES: ReadonlyArray<readonly [string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
]

/** The command that installs `packageName`: for the package manager running this, else the one the app's lockfile shows, else npm. */
export function installCommand(packageName: string, options: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): string {
  const { env = process.env, cwd = process.cwd() } = options
  const agent = /^(pnpm|yarn|bun|npm)\//.exec(env.npm_config_user_agent ?? '')?.[1]
  const manager = agent ?? LOCKFILES.find(([file]) => existsSync(join(cwd, file)))?.[1] ?? 'npm'
  return `${ADD[manager]!} ${packageName}`
}

/** Whether `error` says `packageName` itself isn't there, in Node's, Bun's or Vite's words, and not something it needs. */
function isMissing(error: unknown, packageName: string): boolean {
  if (!(error instanceof Error)) return false
  const { code } = error as Error & { code?: unknown }
  const notFound = code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND' || error.message.startsWith('Failed to load url ')
  if (!notFound) return false
  const name = packageName.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  return new RegExp(`(?:package|module|url) ['"]?${name}(?:['"\\s]|$)`).test(error.message)
}

/**
 * Whether `packageName` resolves from `from` (a resolve, never an import): false only when the package itself is
 * missing, by the same test importOptional() uses, so a package that resolves only for `import` still counts.
 */
export function canResolve(packageName: string, from: string | URL = import.meta.url): boolean {
  try {
    createRequire(from).resolve(packageName)
    return true
  } catch (error) {
    return !isMissing(error, packageName)
  }
}

/**
 * Loads a driver the app installs for itself. `load` is a literal `() => import('pkg')`, so bundlers keep the specifier.
 * `neededFor` opens the error: 'The sqlite connection'.
 */
export async function importOptional<T>(packageName: string, neededFor: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (isMissing(error, packageName)) throw new MissingPackageError(packageName, neededFor, installCommand(packageName))
    throw error
  }
}
