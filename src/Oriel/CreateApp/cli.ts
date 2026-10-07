import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as p from '@clack/prompts'
import { HELP, parseCliArgs, UsageError } from './args'
import type { Manifest } from './compose'
import { createApp, nextSteps, runProcess, StepError, type Runner } from './create'
import { detectPackageManager, packageManagerVersion } from './packageManager'
import { CANCELLED, choose, isInteractive } from './prompts'

export interface MainContext {
  argv: readonly string[]
  env: Readonly<Record<string, string | undefined>>
  cwd: string
  stdin: { isTTY?: boolean }
  stdout: { isTTY?: boolean }
  /** The composed kits; dist/kits next to the built CLI by default. */
  kitsDir?: string
  run?: Runner
}

/** The create-oriel-app package folder: the nearest package.json above this file (dist/index.js or the source). */
export function packageRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir
    if (dirname(dir) === dir) throw new Error('create-oriel-app: no package.json above the CLI.')
  }
}

/** create-oriel-app: returns the exit code. */
export async function main(context: MainContext): Promise<number> {
  const root = packageRoot()
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
  let options
  try {
    options = parseCliArgs(context.argv)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(`create-oriel-app: ${error.message}\nRun create-oriel-app --help for the options.`)
    return 1
  }
  if (options.help) {
    console.log(HELP)
    return 0
  }
  if (options.version) {
    console.log(version)
    return 0
  }

  const interactive = isInteractive(options, context.env, context.stdin, context.stdout)
  const detected = detectPackageManager(context.env.npm_config_user_agent)
  p.intro(`create-oriel-app ${version}`)
  try {
    const choices = await choose(options, { cwd: context.cwd, interactive, detected: detected?.name })
    if (choices === CANCELLED) {
      p.cancel('Cancelled: nothing was created.')
      return 1
    }
    const pm = { name: choices.pm, version: packageManagerVersion(choices.pm, detected) }
    const kitsDir = context.kitsDir ?? join(root, 'dist/kits')
    const packagesDir = context.env.ORIEL_PACKAGES_DIR ? resolve(context.cwd, context.env.ORIEL_PACKAGES_DIR) : undefined
    await createApp({ ...choices, pm, kitsDir, packagesDir }, context.run ?? runProcess, { step: (m) => p.log.step(m), warn: (m) => p.log.warn(m) })
    const manifest = JSON.parse(readFileSync(join(choices.dir, 'package.json'), 'utf8')) as Manifest
    const build = manifest.scripts?.build
    const steps = nextSteps({ dir: choices.dir, pm, install: choices.install, build: typeof build === 'string', ssr: build?.includes('--ssr') === true }, context.cwd)
    p.note(steps.join('\n'), 'Next steps')
    p.outro(`Your ${choices.kit} app is ready.`)
    return 0
  } catch (error) {
    if (error instanceof UsageError || error instanceof StepError) {
      p.log.error(error.message)
      p.outro('Stopped.')
      return 1
    }
    throw error
  }
}
