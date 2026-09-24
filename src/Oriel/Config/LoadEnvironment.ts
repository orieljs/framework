import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'dotenv'

/** Loads .env (or .env.<APP_ENV> when it exists). Never overwrites existing variables. Returns the file loaded, if any. */
export function loadEnvironment(basePath: string): string | undefined {
  const appEnv = process.env.APP_ENV
  const specific = appEnv ? join(basePath, `.env.${appEnv}`) : undefined
  const file = specific && existsSync(specific) ? specific : join(basePath, '.env')
  if (!existsSync(file)) return undefined

  for (const [key, value] of Object.entries(parse(readFileSync(file)))) {
    if (process.env[key] === undefined) process.env[key] = value
  }
  return file
}
