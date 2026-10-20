import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const live = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/live')

test("the Live kit's client check leaves out the route table route:types writes for Inertia pages", () => {
  // `typecheck` runs route:types (for the typed route() on the server), which also writes resources/js/oriel/routes.ts,
  // the browser's route table for Inertia apps: it imports @orieljs/inertia-client, which a Live app doesn't install.
  const scripts = (JSON.parse(readFileSync(join(live, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
  expect(scripts.typecheck).toContain('route:types')
  expect(scripts.typecheck).toContain('tsc -p resources/js')
  const client = JSON.parse(readFileSync(join(live, 'resources/js/tsconfig.json'), 'utf8')) as { exclude?: string[] }
  expect(client.exclude).toContain('oriel')
})
