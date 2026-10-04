import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const manifest = (folder: string) => JSON.parse(readFileSync(`src/Oriel/${folder}/package.json`, 'utf8')) as Record<string, Record<string, string> | undefined>

// One @inertiajs/core means one router: the client helpers and every adapter must ask for the same exact version, so a
// package manager refuses a second copy instead of installing one quietly.
test('inertia-client and every adapter pin the same @inertiajs/core', () => {
  const { version } = JSON.parse(readFileSync('node_modules/@inertiajs/core/package.json', 'utf8')) as { version: string }
  expect(manifest('InertiaClient').peerDependencies?.['@inertiajs/core']).toBe(version)
  for (const adapter of ['InertiaReact', 'InertiaVue', 'InertiaSvelte', 'InertiaSolid', 'InertiaAngular']) {
    expect(manifest(adapter).dependencies?.['@inertiajs/core'], adapter).toBe(version)
  }
})
