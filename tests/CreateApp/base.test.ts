import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { kitAcceptPeers, kitAllowBuilds } from '../../src/Oriel/CreateApp/compose'
import { KITS } from '../../src/Oriel/CreateApp/kits'

const templates = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates')
const base = (path: string) => join(templates, 'base', path)

test("every kit allows esbuild's install script and not better-sqlite3's (its prebuilt binaries work)", () => {
  for (const layers of Object.values(KITS)) expect(kitAllowBuilds(templates, layers)).toMatchObject({ esbuild: true, 'better-sqlite3': false })
})

test("the Angular kit's @angular/build takes the app's vitest 5 for its vitest 4 peer; no other kit needs a rule", () => {
  for (const [kit, layers] of Object.entries(KITS)) expect(kitAcceptPeers(templates, layers), kit).toEqual(kit === 'angular' ? { '@angular/build': ['vitest'] } : {})
})

test("generated apps carry no Oriel license: the app's code is the user's (the skeleton mirror adds it)", () => {
  expect(existsSync(base('LICENSE'))).toBe(false)
  expect(existsSync(base('NOTICE'))).toBe(false)
  expect(JSON.parse(readFileSync(base('package.json'), 'utf8')).license).toBeUndefined()
})

test('the welcome page links Log in and Register (or Dashboard) only when the app has a login route', () => {
  const view = readFileSync(base('resources/views/welcome.tsx'), 'utf8')
  expect(view).toContain("if (!Route.has('login')) return null")
  expect(view).toContain('>Log in</a>')
  expect(view).toContain('>Register</a>')
  expect(view).toContain('>Dashboard</a>')
})

test("the base app's mail config reads MAIL_ENCRYPTION for the smtp mailer", () => {
  const config = readFileSync(join(templates, 'base/config/mail.ts'), 'utf8')
  expect(config).toContain("encryption: env('MAIL_ENCRYPTION')")
})

test("the base template depends on better-sqlite3 at the repository's version", () => {
  const base = JSON.parse(readFileSync(join(templates, 'base/package.json'), 'utf8')) as { dependencies: Record<string, string> }
  const root = JSON.parse(readFileSync(join(templates, '../../../../package.json'), 'utf8')) as { devDependencies: Record<string, string> }

  expect(base.dependencies['better-sqlite3']).toBe('catalog:')
  expect(root.devDependencies['better-sqlite3']).toBe('13.0.3')
})

test("the API kit's config/cors.ts is the file install:api writes", async () => {
  const { CORS_CONFIG_STUB } = await import('@orieljs/http')
  expect(readFileSync(join(templates, 'api/config/cors.ts'), 'utf8')).toBe(CORS_CONFIG_STUB)
})

test("the base app's config/app.ts sets asset_url from ASSET_URL", () => {
  expect(readFileSync(base('config/app.ts'), 'utf8')).toContain("  url: env('APP_URL', 'http://localhost'),\n  asset_url: env('ASSET_URL'),\n")
})

test("the base app's local disk is served, so its files have temporaryUrl()", () => {
  expect(readFileSync(base('config/filesystems.ts'), 'utf8')).toContain("local: { driver: 'local', root: join(basePath, 'storage/app/private'), serve: true },")
})

test('the base template depends on nodemailer at the repository\'s version: its mailer is smtp', () => {
  const base = JSON.parse(readFileSync(join(templates, 'base/package.json'), 'utf8')) as { dependencies: Record<string, string> }
  const root = JSON.parse(readFileSync(join(templates, '../../../../package.json'), 'utf8')) as { devDependencies: Record<string, string> }
  expect(base.dependencies.nodemailer).toBe('catalog:')
  expect(root.devDependencies.nodemailer).toBe('10.3.1')
})

test("the base app's config/database.ts names SQLite's journal_mode, synchronous and busy_timeout", () => {
  const config = readFileSync(base('config/database.ts'), 'utf8')
  expect(config).toMatch(/foreign_key_constraints: true,\n\s+journal_mode: 'wal',\n\s+synchronous: 'normal',\n\s+busy_timeout: 5000,/)
})

test("the base app's PostgreSQL and MySQL connections read their pool size from DB_POOL_MAX, 10 by default or when empty", () => {
  const config = readFileSync(base('config/database.ts'), 'utf8')
  // An empty DB_POOL_MAX (compose passing an unset variable) is 0, which mysql2 reads as no limit: it falls back to 10.
  expect(config.match(/pool: \{ max: Number\(env\('DB_POOL_MAX', 10\)\) \|\| 10 \}/g)).toHaveLength(2)
})
