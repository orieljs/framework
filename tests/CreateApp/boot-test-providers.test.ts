import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultProviders } from '@orieljs/framework'
import { expect, test } from 'vitest'

const template = readFileSync(join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base/tests/Feature/Boot.test.ts'), 'utf8')

test("a new app's boot test counts every framework provider, plus the app's own", () => {
  const counted = Number(/toHaveLength\((\d+)\)/.exec(template)?.[1])
  expect(counted).toBe(defaultProviders().length + 1)
  expect(template).toContain(`// ${defaultProviders().length} framework providers + AppServiceProvider`)
})
