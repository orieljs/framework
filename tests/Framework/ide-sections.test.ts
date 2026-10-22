import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Command } from '@orieljs/contracts'
import { afterEach, describe, expect, test } from 'vitest'
import { commandSection, configSection, envSection, viewSection } from '../../src/Oriel/Framework/ide/sections'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-ide-'))
  dirs.push(dir)
  return dir
}

describe('configSection', () => {
  class Driver {
    readonly name = 'driver'
  }
  const all = {
    app: { name: 'Oriel Blog', debug: false, port: 8000, url: null, key: 'base64:secret-app-key', providers: ['A', 'B'], api_token: 'tok-123' },
    database: { connections: { sqlite: { driver: 'sqlite' }, mysql: { password: 'hunter2', host: '127.0.0.1' } } },
    services: { stripe: { secret: 'sk_live_x' } },
    routing: { createUrlUsing: () => 'x', driver: new Driver() },
  }

  test('flattens nested settings to dotted keys, typed, with the file they come from', () => {
    const section = configSection(all, ['config/app.ts', 'config/database.ts'])
    const byKey = Object.fromEntries(section.map((entry) => [entry.key, entry]))
    expect(byKey['app.name']).toEqual({ key: 'app.name', type: 'string', value: 'Oriel Blog', file: 'config/app.ts' })
    expect(byKey['app.debug']).toEqual({ key: 'app.debug', type: 'boolean', value: false, file: 'config/app.ts' })
    expect(byKey['app.port']).toEqual({ key: 'app.port', type: 'number', value: 8000, file: 'config/app.ts' })
    expect(byKey['app.url']).toEqual({ key: 'app.url', type: 'null', value: null, file: 'config/app.ts' })
    expect(byKey['app.providers']).toEqual({ key: 'app.providers', type: 'array', file: 'config/app.ts' })
    expect(byKey['database.connections.sqlite.driver']).toMatchObject({ type: 'string', value: 'sqlite', file: 'config/database.ts' })
    expect(byKey['services.stripe.secret']).toMatchObject({ type: 'string', file: null })
    expect(byKey['routing.createUrlUsing']).toEqual({ key: 'routing.createUrlUsing', type: 'function', file: null })
    expect(byKey['routing.driver']).toEqual({ key: 'routing.driver', type: 'object', file: null })
    expect(Object.keys(byKey)).not.toContain('app.providers.0')
    expect(Object.keys(byKey)).not.toContain('routing.driver.name')
  })

  test('never gives a URL that carries credentials, whatever its key', () => {
    const section = configSection(
      {
        database: { connections: { pgsql: { url: 'postgres://oriel:s3cret@127.0.0.1:5432/oriel' } } },
        mail: { mailers: { smtp: { url: 'smtp://mailer:pw-mail@smtp.example.com:587' } } },
        app: { url: 'http://localhost:8000' },
      },
      [],
    )
    const byKey = Object.fromEntries(section.map((entry) => [entry.key, entry]))
    expect(byKey['database.connections.pgsql.url']).toEqual({ key: 'database.connections.pgsql.url', type: 'string', file: null })
    expect(byKey['mail.mailers.smtp.url']).not.toHaveProperty('value')
    expect(byKey['app.url']).toMatchObject({ value: 'http://localhost:8000' })
    expect(JSON.stringify(section)).not.toMatch(/s3cret|pw-mail/)
  })

  test('never gives the value of a key that looks secret', () => {
    const section = configSection(all, [])
    for (const key of ['app.key', 'app.api_token', 'database.connections.mysql.password', 'services.stripe.secret']) {
      expect(section.find((entry) => entry.key === key)).not.toHaveProperty('value')
    }
    const text = JSON.stringify(section)
    for (const secret of ['base64:secret-app-key', 'tok-123', 'hunter2', 'sk_live_x']) expect(text).not.toContain(secret)
  })
})

test("envSection names every variable, gives .env.example's values and never .env's", () => {
  const section = envSection('APP_KEY=base64:abc\nAPP_NAME="Oriel Blog"\n# a comment\nDB_PASSWORD=hunter2\n', 'APP_NAME=Oriel\nMAIL_HOST=\n')
  expect(section).toEqual([
    { name: 'APP_KEY', inEnv: true, inExample: false, example: null },
    { name: 'APP_NAME', inEnv: true, inExample: true, example: 'Oriel' },
    { name: 'DB_PASSWORD', inEnv: true, inExample: false, example: null },
    { name: 'MAIL_HOST', inEnv: false, inExample: true, example: '' },
  ])
  const text = JSON.stringify(section)
  expect(text).not.toContain('base64:abc')
  expect(text).not.toContain('hunter2')
  expect(envSection(null, null)).toEqual([])
})

test('viewSection names views as view() takes them, namespaces included, with files relative to the app', () => {
  const base = temp()
  const views = join(base, 'resources/views')
  mkdirSync(join(views, 'posts'), { recursive: true })
  mkdirSync(join(views, 'components/layouts'), { recursive: true })
  writeFileSync(join(views, 'welcome.tsx'), '')
  writeFileSync(join(views, 'posts/index.tsx'), '')
  writeFileSync(join(views, 'components/layouts/app.tsx'), '')
  writeFileSync(join(views, 'notes.md'), '')
  const mail = join(base, 'vendor/mail')
  mkdirSync(mail, { recursive: true })
  writeFileSync(join(mail, 'message.tsx'), '')
  expect(viewSection([views], { mail: [mail] }, ['tsx', 'ts', 'jsx', 'js', 'mjs'], base)).toEqual([
    { name: 'components.layouts.app', file: 'resources/views/components/layouts/app.tsx' },
    { name: 'mail::message', file: 'vendor/mail/message.tsx' },
    { name: 'posts.index', file: 'resources/views/posts/index.tsx' },
    { name: 'welcome', file: 'resources/views/welcome.tsx' },
  ])
  expect(viewSection([join(base, 'missing')], {}, ['tsx'], base)).toEqual([])
})

test("commandSection gives each command's arguments and options as its signature declares them", () => {
  const command = (signature: string, description: string): Command => ({ signature, description, handle: () => 0 })
  const section = commandSection({
    'make:model': command('make:model {name : The model} {--m|migration : Also a migration} {--c|controller}', 'Create a model'),
    inspire: command('inspire', 'Show a quote'),
  })
  expect(section.map((entry) => entry.name)).toEqual(['inspire', 'make:model'])
  const model = section.find((entry) => entry.name === 'make:model')!
  expect(model.description).toBe('Create a model')
  expect(model.arguments).toEqual([{ name: 'name', description: 'The model', required: true, variadic: false, default: undefined }])
  expect(model.options.map((option) => [option.name, option.shortcut, option.mode])).toEqual([
    ['migration', 'm', 'flag'],
    ['controller', 'c', 'flag'],
  ])
})
