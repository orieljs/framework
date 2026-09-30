import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/framework'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'app')
const GOLDEN = join(FIXTURE, 'resources', 'js', 'oriel', 'routes.ts')

class TypesApp extends TestCase {
  static override hooks = { beforeEach, afterEach }
  override createApplication() {
    return Application.configure({ basePath: FIXTURE }).withRouting({ web: 'routes/web.ts' }).create()
  }
}

const t = TypesApp.boot()
let output: string

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'oriel-routes-'))
})

afterEach(() => rmSync(output, { recursive: true, force: true }))

test('route:types writes the committed route module for the fixture app', async () => {
  const file = join(output, 'routes.ts')
  await t.artisan('route:types', { '--output': file, '--server': join(output, 'routes.d.ts') }).assertExitCode(0)
  expect(readFileSync(file, 'utf8')).toBe(readFileSync(GOLDEN, 'utf8'))
})
