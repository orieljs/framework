import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import type { PackageManagerName } from './args'
import type { Manifest } from './compose'
import type { Kit } from './kits'
import { prepareManifest } from './manifest'
import { runCommand, needsShell, runtimeFor, type PackageManager } from './packageManager'
import { ciWorkflow } from './workflow'

export interface CreateOptions {
  /** The target directory (absolute). */
  dir: string
  /** The app's package name (validated). */
  name: string
  kit: Kit
  pm: PackageManager
  /** Install, then key:generate, migrate --force and build (browser kits). */
  install: boolean
  /** git init and a first commit, unless the target is already inside a repository. */
  git: boolean
  /** The target has files: remove them first (.git stays). */
  overwrite: boolean
  /** The composed kits (dist/kits in the package): one folder per kit, plus kits.json. */
  kitsDir: string
  /** ORIEL_PACKAGES_DIR: a folder of packed @orieljs tarballs (the kit matrix only). */
  packagesDir?: string
}

/** Runs a command in `cwd` with the output shown; rejects when it fails. */
export type Runner = (command: string, args: readonly string[], cwd: string) => Promise<void>

export interface Reporter {
  step(message: string): void
  warn(message: string): void
}

/** kits.json in the composed kits folder: what each kit lets run install scripts, and the peers it accepts (layer.json). */
export type KitsMetadata = Record<string, { allowBuilds: Record<string, boolean>; acceptPeers?: Record<string, string[]> }>

/** A step that failed: the message names the command, so the user can run it again by hand. */
export class StepError extends Error {
  override name = 'StepError'
}

export const runProcess: Runner = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = needsShell(command, process.platform)
      ? spawn([command, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
      : spawn(command, args, { cwd, stdio: 'inherit' })
    child.on('error', (error) => reject(new StepError(`${[command, ...args].join(' ')} could not start: ${error.message}`)))
    child.on('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new StepError(`${[command, ...args].join(' ')} failed (${signal ?? `exit code ${code}`}).`)),
    )
  })

/** Whether git can be started. */
export const gitAvailable = (): boolean => spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0

/** Whether `dir` (or the folder it will be created in) is inside a git work tree. */
export function insideGitRepository(dir: string): boolean {
  let probe = dir
  while (!existsSync(probe)) probe = dirname(probe)
  const result = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: probe, encoding: 'utf8' })
  return result.status === 0 && result.stdout.trim() === 'true'
}

/** Whether a directory has anything in it besides .git. */
export const isEmptyDir = (dir: string): boolean => !existsSync(dir) || readdirSync(dir).every((file) => file === '.git')

/**
 * Writes the app: the composed kit, `.gitignore` files, package.json for the package manager, `.env` with the app
 * name and the CI workflow. Then, if asked, installs, sets the key, migrates, builds and makes the first commit.
 */
export async function createApp(options: CreateOptions, run: Runner, report: Reporter): Promise<void> {
  const { dir, pm } = options
  const kit = join(options.kitsDir, options.kit)
  if (!existsSync(kit)) throw new StepError(`The ${options.kit} kit is missing from ${options.kitsDir}.`)
  const metadata = JSON.parse(readFileSync(join(options.kitsDir, 'kits.json'), 'utf8')) as KitsMetadata

  if (options.overwrite && existsSync(dir)) {
    for (const file of readdirSync(dir)) if (file !== '.git') rmSync(join(dir, file), { recursive: true, force: true })
  }
  mkdirSync(dir, { recursive: true })
  cpSync(kit, dir, { recursive: true })
  // npm never packs .gitignore files, so the kits store them as _gitignore.
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (basename(file) === '_gitignore') renameSync(join(dir, file), join(dir, dirname(file), '.gitignore'))
  }

  const template = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  const readme = join(dir, 'README.md')
  if (existsSync(readme)) writeFileSync(readme, readmeCommands(readFileSync(readme, 'utf8'), pm.name, Object.keys(template.scripts ?? {})))
  const { manifest, files } = prepareManifest(template, {
    name: options.name,
    pm,
    allowBuilds: metadata[options.kit]?.allowBuilds ?? {},
    acceptPeers: metadata[options.kit]?.acceptPeers ?? {},
    packagesDir: options.packagesDir,
  })
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  for (const [file, contents] of Object.entries(files)) writeFileSync(join(dir, file), contents)
  if (options.packagesDir) report.warn(`Using the @orieljs packages in ${options.packagesDir} (ORIEL_PACKAGES_DIR).`)

  const example = readFileSync(join(dir, '.env.example'), 'utf8')
  writeFileSync(join(dir, '.env'), example.replace(/^APP_NAME=.*$/m, `APP_NAME=${options.name}`))
  const hasBuild = typeof manifest.scripts?.build === 'string'
  mkdirSync(join(dir, '.github/workflows'), { recursive: true })
  writeFileSync(join(dir, '.github/workflows/ci.yml'), ciWorkflow({ pm, build: hasBuild }))
  report.step(`Created the ${options.kit} app in ${relative(process.cwd(), dir) || '.'}`)

  if (options.install) {
    const runtime = runtimeFor(pm.name)
    report.step(`Installing dependencies with ${pm.name}`)
    await run(pm.name, ['install'], dir)
    report.step('Setting the application key and creating the database')
    await run(runtime, ['oriel', 'key:generate'], dir)
    await run(runtime, ['oriel', 'migrate', '--force'], dir)
    if (hasBuild) {
      report.step('Building the assets')
      await run(pm.name, ['run', 'build'], dir)
    }
  }

  if (options.git) {
    if (!gitAvailable()) {
      report.warn('Skipped git init: git is not installed.')
    } else if (insideGitRepository(dir)) {
      report.warn('Skipped git init: the app is inside a git repository already.')
    } else {
      try {
        await run('git', ['init', '--quiet'], dir)
        await run('git', ['add', '--all'], dir)
      } catch (error) {
        report.warn(`Skipped the first commit: ${(error as Error).message}`)
        return
      }
      await run('git', ['commit', '--quiet', '--message', 'Initial commit'], dir).catch(() =>
        report.warn('Created the git repository, but the first commit failed (is git user.name/user.email set?).'),
      )
    }
  }
}

/**
 * The kits' READMEs give pnpm commands: an app made with another package manager gets its own. Only `pnpm install` and
 * `pnpm <script>` for the app's own scripts change; any other `pnpm <word>` stays as written.
 */
export function readmeCommands(text: string, pm: PackageManagerName, scripts: readonly string[]): string {
  if (pm === 'pnpm') return text
  return text.replace(/\bpnpm ([a-z][\w:-]*)/g, (match, word: string) =>
    word === 'install' ? `${pm} install` : scripts.includes(word) ? runCommand(pm, word) : match,
  )
}

/** The commands to run next, as printed at the end. */
export function nextSteps(options: Pick<CreateOptions, 'dir' | 'pm' | 'install'> & { build: boolean; ssr?: boolean }, cwd = process.cwd()): string[] {
  const runtime = runtimeFor(options.pm.name)
  const path = relative(cwd, options.dir)
  const steps = path === '' ? [] : [`cd ${/\s/.test(path) ? JSON.stringify(path) : path}`]
  if (!options.install) {
    steps.push(`${options.pm.name} install`, `${runtime} oriel key:generate`, `${runtime} oriel migrate`)
    if (options.build) steps.push(runCommand(options.pm.name, 'build'))
  }
  if (options.build) steps.push(`${runCommand(options.pm.name, 'dev')}   # in a second terminal, while you work`)
  if (options.ssr) steps.push(`${runtime} oriel inertia:start-ssr${runtime === 'bun' ? ' --runtime=bun' : ''}   # in production, after a build: server-side rendering`)
  steps.push(`${runtime} oriel serve`)
  return steps
}
