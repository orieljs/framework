import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TWO_FACTOR_COLUMNS_MIGRATION } from './migration'

const NAME = 'add_two_factor_columns_to_users_table'
const pad = (value: number) => String(value).padStart(2, '0')

/** Writes the two-factor columns migration into `directory`, named for `now`; refuses when one is there already. */
export function installTwoFactorMigration(directory: string, now = new Date()): string {
  if (existsSync(directory) && readdirSync(directory).some((file) => file.endsWith(`_${NAME}.ts`))) {
    throw new Error('The two-factor migration is there already: run `oriel migrate`.')
  }
  mkdirSync(directory, { recursive: true })
  const stamp = `${now.getFullYear()}_${pad(now.getMonth() + 1)}_${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const path = join(directory, `${stamp}_${NAME}.ts`)
  writeFileSync(path, TWO_FACTOR_COLUMNS_MIGRATION)
  return path
}
