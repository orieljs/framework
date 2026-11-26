import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const template = readFileSync(join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base/tests/Feature/Boot.test.ts'), 'utf8')

test("a new app's boot test checks the providers in bootstrap/providers.ts and pins no count", () => {
  expect(template).toContain("import providers from '../../bootstrap/providers'")
  expect(template).toContain("test('the application boots in the testing environment with its providers'")
  expect(template).toMatch(/for \(const provider of providers\)[\s\S]*instanceof provider/)
  expect(template).not.toContain('toHaveLength(')
})
