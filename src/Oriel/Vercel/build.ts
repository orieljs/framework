import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Application } from '@orieljs/contracts'
import { LAUNCHER } from './launcher'

export interface VercelBuildOptions {
  /** Where the build output goes, relative to the app. Default: `.vercel/output` (where Vercel looks for it). */
  output?: string
  /** The function's Node runtime. Default: `nodejs22.x`. */
  runtime?: string
  /** The largest function Vercel accepts, unzipped. Default: 250 MB. */
  maxFunctionBytes?: number
  /** The machine the build runs on, which decides the native packages copied. Default: `process.platform`. */
  platform?: string
}

export interface VercelBuildResult {
  /** The function's size, unzipped. */
  functionBytes: number
  /** The files Vercel serves without the function. */
  staticFiles: number
  /** What the build got right but the deploy may not: a build off Linux. */
  warnings: string[]
}

/** Vercel's limit on a function's unzipped size. */
export const VERCEL_FUNCTION_LIMIT = 250 * 1024 * 1024

/** The app's own code, copied whole: Oriel finds routes, providers and Live components by reading these folders. */
const APP_FOLDERS = ['app', 'bootstrap', 'config', 'routes', 'resources', 'lang', 'database']
const APP_FILES = ['package.json', 'tsconfig.json']
/** What the app reads from public/build at run time: the Vite manifest (a scrambled build's class map is in bootstrap/cache). */
const BUILD_FILES = ['manifest.json']
const VITE_CONFIGS = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']

const isEnvFile = (path: string) => /^\.env(\..*)?$/.test(basename(path))
/** A SQLite file in `database/`: local data, which the function couldn't write to anyway. */
const isSqliteFile = (path: string) => /\.(sqlite3?|db)(-wal|-shm|-journal)?$/.test(basename(path))
const PLATFORM_NAMES: Record<string, string> = { darwin: 'macOS', win32: 'Windows' }

/**
 * Writes Vercel's Build Output API v3 folder for an app: `static/` from `public/`, and one Node function holding the
 * app's code, the build files it reads at run time, its production dependencies and the launcher. `.env` files are
 * never copied: the secrets come from Vercel's environment variables.
 */
export async function buildVercelOutput(app: Application, options: VercelBuildOptions = {}): Promise<VercelBuildResult> {
  const base = app.basePath()
  const publicPath = app.publicPath()
  if (existsSync(join(publicPath, 'hot'))) {
    throw new Error('The Vite dev server is running (public/hot exists): stop `npm run dev` and build the assets with `npm run build` first.')
  }
  if (VITE_CONFIGS.some((file) => existsSync(join(base, file))) && !existsSync(join(publicPath, 'build/manifest.json'))) {
    throw new Error("The assets aren't built (public/build/manifest.json is missing): run `npm run build` first.")
  }

  const output = resolve(base, options.output ?? '.vercel/output')
  await rm(output, { recursive: true, force: true })

  const staticFolder = join(output, 'static')
  await mkdir(staticFolder, { recursive: true })
  if (existsSync(publicPath)) {
    await cp(publicPath, staticFolder, { recursive: true, filter: (source) => basename(source) !== 'hot' && !isEnvFile(source) })
  }

  const fn = join(output, 'functions/index.func')
  for (const folder of APP_FOLDERS) {
    const filter = (source: string) => !isEnvFile(source) && !(folder === 'database' && isSqliteFile(source))
    if (existsSync(join(base, folder))) await cp(join(base, folder), join(fn, folder), { recursive: true, filter })
  }
  for (const file of APP_FILES) if (existsSync(join(base, file))) await cp(join(base, file), join(fn, file))
  for (const file of BUILD_FILES) {
    const source = join(publicPath, 'build', file)
    if (existsSync(source)) await cp(source, join(fn, relative(base, publicPath), 'build', file))
  }
  await copyDependencies(base, fn)
  await writeFile(join(fn, 'index.mjs'), LAUNCHER)
  const vcConfig = { runtime: options.runtime ?? 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true }
  await writeFile(join(fn, '.vc-config.json'), `${JSON.stringify(vcConfig, null, 2)}\n`)
  const config = {
    version: 3,
    routes: [
      // The built assets' names change with their content, so they're cached for a year, as serve() does.
      { src: '^/build/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
      { handle: 'filesystem' },
      { src: '/(.*)', dest: '/index' },
    ],
  }
  await writeFile(join(output, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)

  const functionBytes = sizeOf(fn)
  const limit = options.maxFunctionBytes ?? VERCEL_FUNCTION_LIMIT
  if (functionBytes > limit) {
    throw new Error(`The function is ${megabytes(functionBytes)}, larger than Vercel allows (${megabytes(limit)}): move what it doesn't need at run time to devDependencies.`)
  }
  const platform = options.platform ?? process.platform
  const warnings =
    platform === 'linux'
      ? []
      : [
          `Built on ${PLATFORM_NAMES[platform] ?? platform}: the function's native packages (such as esbuild, which tsx needs) only run on this kind of machine, and Vercel's functions run on Linux. Let Vercel run the build, or build on Linux.`,
        ]
  return { functionBytes, staticFiles: countFiles(staticFolder), warnings }
}

/**
 * Copies the app's production dependencies (its `dependencies`, and `tsx`, which the launcher uses) with everything
 * they depend on, found as Node finds them. A package needed in two versions keeps the first at the top and nests the
 * other under the package that needs it.
 */
async function copyDependencies(base: string, fn: string): Promise<void> {
  const manifest = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }
  const topLevel = new Map<string, string>()
  const copied = new Set<string>()

  const visit = async (name: string, from: string, into: string): Promise<void> => {
    const found = locate(name, from)
    if (found === undefined) return
    const real = realpathSync(found)
    let destination = join(fn, 'node_modules', name)
    const top = topLevel.get(name)
    if (top === undefined) topLevel.set(name, real)
    else if (top !== real) destination = join(into, name)
    if (copied.has(destination)) return
    copied.add(destination)
    await cp(real, destination, {
      recursive: true,
      dereference: true,
      filter: (source) => source === real || !['node_modules', '.bin', '.git'].includes(basename(source)),
    })
    const pkg = JSON.parse(readFileSync(join(real, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }
    for (const dependency of [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {})]) {
      await visit(dependency, real, join(destination, 'node_modules'))
    }
  }

  for (const name of [...Object.keys(manifest.dependencies ?? {}), 'tsx']) await visit(name, base, join(fn, 'node_modules'))
}

/** Where Node finds a package from a folder: `node_modules/<name>` in it or any folder above it. */
function locate(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = basename(dir) === 'node_modules' ? join(dir, name) : join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dirname(dir) === dir) return undefined
  }
}

function sizeOf(folder: string): number {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .reduce((total, entry) => total + statSync(join(entry.parentPath, entry.name)).size, 0)
}

function countFiles(folder: string): number {
  return readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).length
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`
