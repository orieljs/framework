import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'

const services = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base/config/services.ts')

test("a new app has config/services.ts, as Laravel's has config/services.php, for config('services.…')", async () => {
  expect(existsSync(services)).toBe(true)
  const loaded = (await import(pathToFileURL(services).href)) as { default: unknown }
  expect(loaded.default).toEqual({})
})
