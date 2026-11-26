import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'dotenv'

/** Keys whose value is single-quoted in the file: phpdotenv leaves those literal (no ${NAME} expansion). */
function singleQuoted(source: string): Set<string> {
  const keys = new Set<string>()
  for (const match of source.matchAll(/^[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=[ \t]*'/gm)) keys.add(match[1]!)
  return keys
}

/** `--env=<e>` or `--env <e>` among a command's arguments, before `--` (Laravel reads it the same way, from argv). */
function envOption(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token === '--') return undefined
    if (token.startsWith('--env=')) return token.slice('--env='.length) || undefined
    if (token === '--env' && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('-')) return argv[i + 1]
  }
  return undefined
}

/**
 * Loads .env (or .env.<APP_ENV> when it exists). Never overwrites existing variables. Returns the file loaded, if any.
 * Like phpdotenv, `${NAME}` in an unquoted or double-quoted value becomes the variable's value (one set earlier in the
 * file, or in the environment); single-quoted values and unknown names stay as written. A command's `--env=<e>` sets
 * APP_ENV first, over the environment's, as Laravel's environment detection does.
 */
export function loadEnvironment(basePath: string, argv: readonly string[] = process.argv.slice(2)): string | undefined {
  const option = envOption(argv)
  if (option !== undefined) process.env.APP_ENV = option
  const appEnv = process.env.APP_ENV
  const specific = appEnv ? join(basePath, `.env.${appEnv}`) : undefined
  const file = specific && existsSync(specific) ? specific : join(basePath, '.env')
  if (!existsSync(file)) return undefined

  const source = readFileSync(file, 'utf8')
  const literal = singleQuoted(source)
  for (const [key, raw] of Object.entries(parse(source))) {
    const value = literal.has(key) ? raw : raw.replace(/\$\{([A-Za-z_][A-Za-z0-9_.]*)\}/g, (match, name: string) => process.env[name] ?? match)
    if (process.env[key] === undefined) process.env[key] = value
  }
  return file
}
