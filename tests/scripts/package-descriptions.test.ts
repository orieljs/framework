import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// What npm and the VS Code Marketplace show for each package: its description, and the extension's status line.

const oriel = join(import.meta.dirname, '../../src/Oriel')
const manifests = readdirSync(oriel, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    try {
      return [JSON.parse(readFileSync(join(oriel, entry.name, 'package.json'), 'utf8')) as { name: string; description?: string }]
    } catch {
      return []
    }
  })

test('every package says what it does', () => {
  expect(manifests.length).toBeGreaterThan(40)
  const placeholders = manifests.filter(({ description }) => /^The Oriel \w+ component\.$/.test(description ?? '')).map(({ name }) => name)
  const empty = manifests.filter(({ description }) => (description ?? '').trim() === '').map(({ name }) => name)
  const long = manifests.filter(({ description }) => (description ?? '').length > 120).map(({ name }) => name)
  expect({ placeholders, empty, long }).toEqual({ placeholders: [], empty: [], long: [] })
})

test("the VS Code README doesn't call its 1.x release early alpha", () => {
  expect(readFileSync(join(oriel, 'VSCode/README.md'), 'utf8')).not.toMatch(/early alpha/i)
})

test('each package README calls the release a beta, and so does the upgrade guide', () => {
  const readmes = readdirSync(oriel, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'VSCode')
    .flatMap((entry) => {
      try {
        return [[entry.name, readFileSync(join(oriel, entry.name, 'README.md'), 'utf8')] as const]
      } catch {
        return []
      }
    })
  expect(readmes.length).toBeGreaterThan(40)
  const unmarked = readmes.filter(([, text]) => !text.includes('Status: beta. APIs may still change before 1.0.')).map(([name]) => name)
  const alpha = readmes.filter(([, text]) => /early alpha/i.test(text)).map(([name]) => name)
  expect({ unmarked, alpha }).toEqual({ unmarked: [], alpha: [] })
  expect(readFileSync(join(oriel, 'VSCode/README.md'), 'utf8')).not.toMatch(/is in alpha/i)
  expect(readFileSync(join(import.meta.dirname, '../../docs/upgrade.md'), 'utf8')).not.toMatch(/is in alpha/i)
})
