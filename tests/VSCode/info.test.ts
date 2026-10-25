import { describe, expect, test } from 'vitest'
import { IdeInfoError, parseIdeInfo, supportsIdeInfo } from '../../src/Oriel/VSCode/core/info'

const document = {
  schema: 1,
  oriel: { version: '0.1.0-alpha.10', runtime: 'node', runtimeVersion: '24.19.0', environment: 'local', basePath: '/app' },
  commands: [],
  routes: [],
  config: [],
  env: [],
  views: [],
  live: [],
  rules: ['required'],
  inertia: null,
}

describe('parseIdeInfo', () => {
  test('reads the document oriel ide:info prints', () => {
    expect(parseIdeInfo(`${JSON.stringify(document)}\n`)).toEqual(document)
  })

  test('reads it after whatever the package manager or the app printed first', () => {
    const stdout = `npm warn config production Use \`--omit=dev\` instead.\n\n{"not":"it"}\n${JSON.stringify(document)}\n`
    expect(parseIdeInfo(stdout).rules).toEqual(['required'])
  })

  test('refuses a schema it does not know', () => {
    expect(() => parseIdeInfo(JSON.stringify({ ...document, schema: 2 }))).toThrow(new IdeInfoError('unsupported schema 2'))
  })

  test('refuses output with no document in it', () => {
    expect(() => parseIdeInfo('Error: Cannot find module routes/web.ts\n')).toThrow(IdeInfoError)
    expect(() => parseIdeInfo('')).toThrow(IdeInfoError)
  })
})

describe('supportsIdeInfo', () => {
  test('ide:info arrived in 0.1.0-alpha.9', () => {
    expect(supportsIdeInfo('0.1.0-alpha.8')).toBe(false)
    expect(supportsIdeInfo('0.1.0-alpha.9')).toBe(true)
    expect(supportsIdeInfo('0.1.0-alpha.10')).toBe(true)
    expect(supportsIdeInfo('0.1.0-beta.1')).toBe(true)
    expect(supportsIdeInfo('0.1.0')).toBe(true)
    expect(supportsIdeInfo('1.2.3')).toBe(true)
  })

  test('older lines and what is not a version are unsupported', () => {
    expect(supportsIdeInfo('0.0.9')).toBe(false)
    expect(supportsIdeInfo('0.1.0-alpha.1')).toBe(false)
    expect(supportsIdeInfo('workspace:*')).toBe(false)
    expect(supportsIdeInfo('')).toBe(false)
  })
})
