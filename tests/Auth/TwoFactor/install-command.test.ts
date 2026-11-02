import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TWO_FACTOR_COLUMNS_MIGRATION } from '@orieljs/auth'
import { afterEach, expect, test } from 'vitest'
import { installTwoFactorMigration } from '../../../src/Oriel/Auth/TwoFactor/InstallCommand'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test('two-factor:install writes the columns migration once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-two-factor-'))
  dirs.push(dir)
  const written = installTwoFactorMigration(dir, new Date('2026-11-02T10:15:30'))
  expect(written).toBe(join(dir, '2026_11_02_101530_add_two_factor_columns_to_users_table.ts'))
  expect(readFileSync(written, 'utf8')).toBe(TWO_FACTOR_COLUMNS_MIGRATION)
  for (const column of ['two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at', 'two_factor_method']) {
    expect(TWO_FACTOR_COLUMNS_MIGRATION).toContain(`'${column}'`)
  }
  expect(() => installTwoFactorMigration(dir)).toThrow(/already/)
  expect(readdirSync(dir)).toHaveLength(1)
})

test('oriel two-factor:install writes it into database/migrations, and says so; a second run fails', async () => {
  const { Application } = await import('@orieljs/framework')
  const { ConsoleKernel, ConfigRepository } = await import('@orieljs/framework/contracts')
  const base = mkdtempSync(join(tmpdir(), 'oriel-two-factor-app-'))
  dirs.push(base)
  const app = await Application.configure({ basePath: base }).create()
  await app.boot()
  expect(app.make(ConfigRepository).get('auth.two_factor.default')).toBe('email')
  const kernel = app.make(ConsoleKernel)
  expect(await kernel.call('two-factor:install')).toBe(0)
  expect(kernel.output()).toContain('add_two_factor_columns_to_users_table')
  expect(readdirSync(join(base, 'database/migrations'))).toHaveLength(1)
  expect(await kernel.call('two-factor:install')).toBe(1)
}, 30_000)
