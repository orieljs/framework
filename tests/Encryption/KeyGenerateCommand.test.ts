import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, Encrypter as EncrypterToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { EncryptionServiceProvider, keyGenerateHandler, type KeyGenerateIO } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { afterEach, beforeEach, expect, test } from 'vitest'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-keygen-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  Container.setInstance(undefined)
})

function io(options: Record<string, boolean> = {}) {
  const out: string[] = []
  const command: KeyGenerateIO = {
    option: (name) => options[name] ?? false,
    info: (m) => out.push(`info:${m}`),
    line: (m) => out.push(`line:${m}`),
    error: (m) => out.push(`error:${m}`),
  }
  return { command, out }
}

async function makeApp(appConfig: Record<string, unknown> = {}) {
  const app = new Application(dir)
  app.instance(ConfigRepository, new Repository({ app: appConfig }))
  await app.register(EncryptionServiceProvider)
  return app
}

const KEY_LINE = /^APP_KEY=base64:[A-Za-z0-9+/]{43}=$/m

test('writes a new base64 key into .env, updates config and rebuilds the Encrypter', async () => {
  writeFileSync(join(dir, '.env'), 'APP_NAME=Oriel\nAPP_KEY=\nAPP_DEBUG=true\n')
  const app = await makeApp({ key: `base64:${Buffer.alloc(32, 1).toString('base64')}`, env: 'local' })
  const before = app.make(EncrypterToken)
  const { command, out } = io()
  expect(await keyGenerateHandler(app).call(command)).toBe(0)
  const env = readFileSync(join(dir, '.env'), 'utf8')
  expect(env).toMatch(KEY_LINE)
  expect(env).toContain('APP_NAME=Oriel\n')
  expect(env).toContain('APP_DEBUG=true\n')
  const key = /^APP_KEY=(.*)$/m.exec(env)![1]
  expect(app.make(ConfigRepository).get('app.key')).toBe(key)
  expect(app.make(EncrypterToken)).not.toBe(before)
  expect(Buffer.from(app.make(EncrypterToken).getKey()).toString('base64')).toBe(key!.slice(7))
  expect(out).toEqual(['info:Application key set successfully.'])
})

test('--show prints a key and changes nothing', async () => {
  writeFileSync(join(dir, '.env'), 'APP_KEY=\n')
  const app = await makeApp()
  const { command, out } = io({ show: true })
  expect(await keyGenerateHandler(app).call(command)).toBe(0)
  expect(out).toEqual([expect.stringMatching(/^line:base64:[A-Za-z0-9+/]{43}=$/)])
  expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('APP_KEY=\n')
})

test('fails when .env has no APP_KEY line (or no .env at all)', async () => {
  const app = await makeApp()
  const missingFile = io()
  expect(await keyGenerateHandler(app).call(missingFile.command)).toBe(1)
  expect(missingFile.out).toEqual(['error:Unable to set application key. No APP_KEY variable was found in the .env file.'])
  writeFileSync(join(dir, '.env'), 'APP_NAME=Oriel\n')
  expect(await keyGenerateHandler(app).call(io().command)).toBe(1)
  expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('APP_NAME=Oriel\n')
})

test('in production an existing key is only replaced with --force', async () => {
  writeFileSync(join(dir, '.env'), 'APP_KEY=base64:old\n')
  const app = await makeApp({ key: 'base64:old', env: 'production' })
  const refused = io()
  expect(await keyGenerateHandler(app).call(refused.command)).toBe(1)
  expect(refused.out[0]).toMatch(/^error:Application In Production!/)
  expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('APP_KEY=base64:old\n')
  expect(await keyGenerateHandler(app).call(io({ force: true }).command)).toBe(0)
  expect(readFileSync(join(dir, '.env'), 'utf8')).toMatch(KEY_LINE)
})
