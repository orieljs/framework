import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const dist = new URL('../../src/Oriel/Framework/dist/', import.meta.url)

// Importing the whole bundle takes about a second alone, and several times that on a busy machine: 30 s, not the default 5.
describe.skipIf(!existsSync(new URL('index.js', dist)))('built framework', { timeout: 30_000 }, () => {
  test('the framework imports no driver when it loads', () => {
    const dir = fileURLToPath(dist)
    const staticImport = /(?:\bfrom\s*|\bimport\s*)["'](better-sqlite3|pg|mysql2|ioredis|nodemailer|@vercel\/blob|@aws-sdk\/[^"']+)["']/
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.js'))) {
      expect(staticImport.exec(readFileSync(join(dir, file), 'utf8'))?.[0], file).toBeUndefined()
    }
  })

  test('class Container is defined in exactly one dist file', () => {
    const dir = fileURLToPath(dist)
    const definitions = readdirSync(dir)
      .filter((file) => file.endsWith('.js'))
      .filter((file) => /\bclass\s+_?Container\b/.test(readFileSync(join(dir, file), 'utf8')))
    expect(definitions).toHaveLength(1)
  })

  test('Live is bundled once: one Component class, shared by the main and testing entries', async () => {
    const dir = fileURLToPath(dist)
    const definitions = readdirSync(dir)
      .filter((file) => file.endsWith('.js'))
      // esbuild emits a class with static fields as `var Component = class …`.
      .filter((file) => /\bclass\s+_?Component\b|\b(?:var|let|const)\s+_?Component\d*\s*=\s*class\b/.test(readFileSync(join(dir, file), 'utf8')))
    expect(definitions).toHaveLength(1)
    const main = await import(new URL('index.js', dist).href)
    const testing = await import(new URL('testing.js', dist).href)
    expect(testing.Live).toBe(main.Live)
    expect(main.defaultProviders()).toContain(main.LiveServiceProvider)
  })

  test('the testing and main entries share one container', async () => {
    const main = await import(new URL('index.js', dist).href)
    const testing = await import(new URL('testing.js', dist).href)
    const contracts = await import(new URL('contracts.js', dist).href)
    expect(testing.TestCase).toBeDefined()

    const dir = mkdtempSync(join(tmpdir(), 'oriel-dist-'))
    process.env.APP_KEY ??= 'base64:' + Buffer.alloc(32, 1).toString('base64')
    try {
      const application = await main.Application.configure({ basePath: dir }).create()
      await application.boot()
      const fake = main.Mail.fake()
      // The fake class comes from the testing entry; instanceof only holds when both entries share the fake's module.
      expect(fake).toBeInstanceOf(testing.MailFake)
      // The facade swapped it into the container that the main entry's app() and Container resolve.
      expect(main.Mail.getFacadeRoot()).toBe(fake)
      expect(main.app(contracts.MailManager)).toBe(fake)
      expect(main.Container.getInstance()?.make(contracts.MailManager)).toBe(fake)
      expect(main.Container.getInstance()).toBeInstanceOf(main.Container)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
