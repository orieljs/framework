import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
// @ts-expect-error -- a plain .mjs module, without types
import { APP_PACKAGES } from '../../scripts/app-packages.mjs'

const root = join(import.meta.dirname, '../../src/Oriel')
const manifest = (folder: string) => JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')) as { name: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string> }
const folderOf = new Map(readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => [manifest(entry.name).name, entry.name]))

test("packs every @orieljs package the packed ones depend on, so a kit app installs without npm's copy", () => {
  for (const folder of APP_PACKAGES as string[]) {
    const pkg = manifest(folder)
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }).filter((dep) => dep.startsWith('@orieljs/'))) {
      expect(APP_PACKAGES, `${pkg.name} depends on ${name}`).toContain(folderOf.get(name))
    }
  }
})

test('pack-local packs that list, which comes from a module that runs nothing when imported (pack-local builds)', () => {
  const script = readFileSync(join(import.meta.dirname, '../../scripts/pack-local.mjs'), 'utf8')
  expect(script).toContain("import { APP_PACKAGES } from './app-packages.mjs'")
  const list = readFileSync(join(import.meta.dirname, '../../scripts/app-packages.mjs'), 'utf8')
  expect(list).not.toMatch(/child_process|execFileSync|spawn/)
})
