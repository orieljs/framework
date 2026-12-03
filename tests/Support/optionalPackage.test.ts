import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MissingPackageError, canResolve, importOptional, installCommand } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let app: string
const original = process.env.npm_config_user_agent

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'oriel-optional-'))
})
afterEach(() => {
  rmSync(app, { recursive: true, force: true })
  if (original === undefined) delete process.env.npm_config_user_agent
  else process.env.npm_config_user_agent = original
})

const notFound = (message: string, code: string | undefined = 'ERR_MODULE_NOT_FOUND') => Object.assign(new Error(message), { code })

describe('importOptional()', () => {
  test('gives back the package when it is there', async () => {
    await expect(importOptional('thing', 'This', async () => ({ ok: true }))).resolves.toEqual({ ok: true })
  })

  test('a missing package names itself and the install command', async () => {
    process.env.npm_config_user_agent = 'pnpm/10.34.5 npm/? node/v24.0.0 darwin arm64'

    const failing = importOptional('better-sqlite3', 'The sqlite connection', async () => {
      throw notFound("Cannot find package 'better-sqlite3' imported from /app/node_modules/@orieljs/framework/dist/index.js")
    })

    await expect(failing).rejects.toBeInstanceOf(MissingPackageError)
    await expect(failing).rejects.toThrow('The sqlite connection needs the better-sqlite3 package. Install it with: pnpm add better-sqlite3')
    await expect(failing).rejects.toMatchObject({ packageName: 'better-sqlite3', neededFor: 'The sqlite connection', command: 'pnpm add better-sqlite3' })
  })

  test.each([
    ['Node', notFound("Cannot find package 'better-sqlite3' imported from /app/index.js")],
    ['Node, as CommonJS', notFound("Cannot find module 'better-sqlite3'\nRequire stack:\n- /app/index.js", 'MODULE_NOT_FOUND')],
    ['Bun', notFound("Cannot find package 'better-sqlite3' from '/app/index.js'")],
    ['Vite', notFound('Failed to load url better-sqlite3 (resolved id: better-sqlite3) in /app/index.js. Does the file exist?', undefined)],
  ])("Node's, Bun's and Vite's not-found errors all become MissingPackageError: %s", async (_runtime, error) => {
    await expect(
      importOptional('better-sqlite3', 'The sqlite connection', async () => {
        throw error
      }),
    ).rejects.toBeInstanceOf(MissingPackageError)
  })

  test('a scoped package is recognised too', async () => {
    const failing = importOptional('@aws-sdk/client-s3', 'The s3 disk', async () => {
      throw notFound("Cannot find package '@aws-sdk/client-s3' imported from /app/index.js")
    })

    await expect(failing).rejects.toMatchObject({ packageName: '@aws-sdk/client-s3' })
  })

  test('a missing package inside the package, or another error, is thrown as it is', async () => {
    const inside = notFound("Cannot find package 'bindings' imported from /app/node_modules/better-sqlite3/lib/database.js")
    await expect(
      importOptional('better-sqlite3', 'The sqlite connection', async () => {
        throw inside
      }),
    ).rejects.toBe(inside)

    const other = new Error('the native module was built for another Node version')
    await expect(
      importOptional('better-sqlite3', 'The sqlite connection', async () => {
        throw other
      }),
    ).rejects.toBe(other)

    const similar = notFound("Cannot find package 'better-sqlite3-extra' imported from /app/index.js")
    await expect(
      importOptional('better-sqlite3', 'The sqlite connection', async () => {
        throw similar
      }),
    ).rejects.toBe(similar)
  })

  test('a real missing package imported by Node gives MissingPackageError', () => {
    const fixture = join(import.meta.dirname, 'fixtures/missing-package.ts')
    const isBun = typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined'
    const args = isBun ? [fixture] : ['--import', 'tsx', fixture]

    const output = execFileSync(process.execPath, args, { encoding: 'utf8' })

    expect(JSON.parse(output)).toMatchObject({ name: 'MissingPackageError', packageName: 'oriel-no-such-package' })
  })
})

describe('installCommand()', () => {
  test.each([
    ['pnpm/10.34.5 npm/? node/v24.0.0', 'pnpm add pg'],
    ['yarn/4.1.0 npm/? node/v24.0.0', 'yarn add pg'],
    ['bun/1.4.2 npm/? node/v24.0.0', 'bun add pg'],
    ['npm/11.0.0 node/v24.0.0', 'npm install pg'],
  ])('follows the user agent: %s', (agent, command) => {
    expect(installCommand('pg', { env: { npm_config_user_agent: agent }, cwd: app })).toBe(command)
  })

  test.each([
    ['pnpm-lock.yaml', 'pnpm add pg'],
    ['yarn.lock', 'yarn add pg'],
    ['bun.lock', 'bun add pg'],
    ['bun.lockb', 'bun add pg'],
    ['package-lock.json', 'npm install pg'],
  ])('then the lockfile: %s', (file, command) => {
    writeFileSync(join(app, file), '')

    expect(installCommand('pg', { env: {}, cwd: app })).toBe(command)
  })

  test('then npm', () => {
    expect(installCommand('pg', { env: {}, cwd: app })).toBe('npm install pg')
  })
})

test('canResolve() finds an installed package and not a missing one', () => {
  const mail = new URL('../../src/Oriel/Mail/index.ts', import.meta.url)
  expect(canResolve('nodemailer', mail)).toBe(true)
  expect(canResolve('oriel-no-such-package', mail)).toBe(false)
})
