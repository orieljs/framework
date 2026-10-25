import { describe, expect, test } from 'vitest'
import { detectRuntime, isOrielApp } from '../../src/Oriel/VSCode/core/project'

describe('detectRuntime', () => {
  test('an app with a Bun lockfile runs on Bun', () => {
    expect(detectRuntime(['package.json', 'bun.lock'], {})).toBe('bun')
    expect(detectRuntime(['package.json', 'bun.lockb'], {})).toBe('bun')
  })

  test("an app whose scripts run `bun oriel` runs on Bun (create-oriel-app writes them so for Bun)", () => {
    expect(detectRuntime(['package.json', 'pnpm-lock.yaml'], { start: 'bun oriel serve' })).toBe('bun')
  })

  test('anything else runs on Node', () => {
    expect(detectRuntime(['package.json', 'package-lock.json'], { start: 'node oriel serve' })).toBe('node')
    expect(detectRuntime([], {})).toBe('node')
  })

  test('the setting wins', () => {
    expect(detectRuntime(['bun.lock'], { start: 'bun oriel serve' }, 'node')).toBe('node')
    expect(detectRuntime(['package-lock.json'], {}, 'bun')).toBe('bun')
  })
})

describe('isOrielApp', () => {
  test('needs the oriel file and @orieljs/framework among the dependencies', () => {
    const manifest = { dependencies: { '@orieljs/framework': '^0.1.0-alpha.10' } }
    expect(isOrielApp(manifest, true)).toBe(true)
    expect(isOrielApp(manifest, false)).toBe(false)
    expect(isOrielApp({ dependencies: { express: '^5.0.0' } }, true)).toBe(false)
    expect(isOrielApp({ devDependencies: { '@orieljs/framework': '^0.1.0-alpha.10' } }, true)).toBe(false)
    expect(isOrielApp(null, true)).toBe(false)
    expect(isOrielApp('{}', true)).toBe(false)
  })
})
