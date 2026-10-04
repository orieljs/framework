import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const script = join(import.meta.dirname, '../../scripts/sync-version.mjs')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

test('writes the framework package version into Application.version', () => {
  const root = mkdtempSync(join(tmpdir(), 'oriel-'))
  dirs.push(root)
  mkdirSync(join(root, 'src/Oriel/Framework'), { recursive: true })
  mkdirSync(join(root, 'src/Oriel/Foundation'), { recursive: true })
  writeFileSync(join(root, 'src/Oriel/Framework/package.json'), JSON.stringify({ version: '0.1.0-alpha.3' }))
  writeFileSync(join(root, 'src/Oriel/Foundation/Application.ts'), "class Application {\n  readonly version = '0.1.0-alpha.2'\n}\n")
  execFileSync('node', [script], { env: { ...process.env, ORIEL_ROOT: root }, stdio: 'pipe' })
  expect(readFileSync(join(root, 'src/Oriel/Foundation/Application.ts'), 'utf8')).toContain("readonly version = '0.1.0-alpha.3'")
})
