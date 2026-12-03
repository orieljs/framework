import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as util from 'node:util'

/**
 * This process's environment as it was when the framework loaded, which is before `createApplication()` reads `.env`:
 * that never overwrites a variable, so a server started with the current environment would keep every old value.
 */
const launchEnvironment: Readonly<NodeJS.ProcessEnv> = Object.freeze({ ...process.env })

/**
 * Every file Bun may read into process.env from the working directory before any code runs, whatever the NODE_ENV:
 * `.env`, `.env.<mode>`, `.env.local` and `.env.<mode>.local`, for the modes development, production and test.
 */
export const BUN_ENV_FILES: readonly string[] = [
  '.env',
  '.env.development',
  '.env.production',
  '.env.test',
  '.env.local',
  '.env.development.local',
  '.env.production.local',
  '.env.test.local',
]

export interface ServerEnvironmentOptions {
  /** Default: the environment this process started with (above). */
  launched?: NodeJS.ProcessEnv
  /** Default: whether this process runs on Bun. */
  bun?: boolean
  /** Where Bun read its env files from. Default: the working directory. */
  cwd?: string
  /** Default: `util.parseEnv`, which some supported runtimes lack (passing `undefined` stands for that). */
  parseEnv?: ((content: string) => NodeJS.Dict<string>) | undefined
}

/** `$NAME` and `${NAME}` replaced with their values, as Bun expands an env file. */
const expand = (value: string, env: NodeJS.ProcessEnv): string =>
  value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_match, braced?: string, bare?: string) => env[braced ?? bare!] ?? '')

/**
 * The environment for each server `serve --watch` starts: the one this process started with, so the server reads
 * `.env` again and an edit applies. On Bun, which loads its env files before any code runs, a variable whose value is
 * the one in such a file (as written, or expanded) is left out too, so the new process loads it again; a variable set
 * to another value (in the shell) stays.
 */
export function serverEnvironment(options: ServerEnvironmentOptions = {}): NodeJS.ProcessEnv {
  const launched = options.launched ?? launchEnvironment
  const env: NodeJS.ProcessEnv = { ...launched }
  if (!(options.bun ?? process.versions.bun !== undefined)) return env
  // util.parseEnv is newer than some supported runtimes (a namespace import, so its absence fails nothing at load):
  // without it the env files are not read, and the environment is the launch copy, as on Node.
  const parseEnv = 'parseEnv' in options ? options.parseEnv : (util.parseEnv as typeof util.parseEnv | undefined)
  if (typeof parseEnv !== 'function') return env
  const cwd = options.cwd ?? process.cwd()
  for (const name of BUN_ENV_FILES) {
    const file = join(cwd, name)
    if (!existsSync(file)) continue
    let values: NodeJS.Dict<string>
    try {
      values = parseEnv(readFileSync(file, 'utf8'))
    } catch {
      continue
    }
    for (const [key, raw] of Object.entries(values)) {
      const value = launched[key]
      if (raw !== undefined && value !== undefined && (value === raw || value === expand(raw, launched))) delete env[key]
    }
  }
  return env
}

/**
 * `--env=<e>` or `--env <e>` among a command's arguments, before `--`: the rule of Config's `loadEnvironment()`, copied
 * here because Http may not import Config.
 */
export function envArgument(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--') return undefined
    if (token.startsWith('--env=')) return token.slice('--env='.length) || undefined
    if (token === '--env' && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('-')) return argv[i + 1]
  }
  return undefined
}
