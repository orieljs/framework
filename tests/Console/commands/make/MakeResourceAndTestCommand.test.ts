import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Kernel,
  MakeResourceCommand,
  MakeTestCommand,
  QueuedConsoleInput,
} from '@orieljs/console'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let base: string
let app: Container

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-console-'))
  app = new Container()
  app.instance(Application, {
    appPath: (p = '') => join(base, 'app', p),
    basePath: (p = '') => join(base, p),
  } as unknown as Application)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

function makeKernel() {
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  return { kernel, output }
}

describe('MakeResourceCommand', () => {
  test('a plain resource extends JsonResource', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeResourceCommand)
    expect(await kernel.handle(['make:resource', 'UserResource'])).toBe(0)
    const content = readFileSync(join(base, 'app/Http/Resources/UserResource.ts'), 'utf8')
    expect(content).toContain("import { JsonResource } from '@orieljs/framework'")
    expect(content).toContain('export class UserResource extends JsonResource {')
    expect(content).toContain('override toArray(request: HttpRequest) {')
    expect(content).toContain('return super.toArray(request)')
  })

  test('--collection, or a name ending in Collection, writes a ResourceCollection', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeResourceCommand)
    await kernel.handle(['make:resource', 'UserCollection'])
    await kernel.handle(['make:resource', 'Members', '--collection'])
    for (const name of ['UserCollection', 'Members']) {
      const content = readFileSync(join(base, `app/Http/Resources/${name}.ts`), 'utf8')
      expect([name, content.includes(`export class ${name} extends ResourceCollection {`)]).toEqual([name, true])
      expect(content).toContain("import { ResourceCollection } from '@orieljs/framework'")
    }
  })
})

describe('MakeTestCommand', () => {
  test('defaults to tests/Feature, with a .test.ts extension for the Vitest glob', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeTestCommand)
    expect(await kernel.handle(['make:test', 'UserCanLogin'])).toBe(0)
    const file = join(base, 'tests/Feature/UserCanLogin.test.ts')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain(`describe('UserCanLoginTest'`)
  })

  test('reports the generated file as a Test, like Laravel', async () => {
    const { kernel, output } = makeKernel()
    kernel.register(MakeTestCommand)
    await kernel.handle(['make:test', 'Checkout'])
    expect(output.stdout).toBe(`Test [${join(base, 'tests/Feature/Checkout.test.ts')}] created successfully.\n`)
    await kernel.handle(['make:test', 'Checkout'])
    expect(output.stderr).toBe('Test already exists.\n')
  })

  test('a name that is only Test keeps it, so the file is not called .test.ts', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeTestCommand)
    expect(await kernel.handle(['make:test', 'Test'])).toBe(0)
    expect(existsSync(join(base, 'tests/Feature/Test.test.ts'))).toBe(true)
    expect(existsSync(join(base, 'tests/Feature/.test.ts'))).toBe(false)
  })

  test('a trailing Test is not doubled in the file name, and the existing-file check uses it', async () => {
    const { kernel, output } = makeKernel()
    kernel.register(MakeTestCommand)
    await kernel.handle(['make:test', 'UserTest'])
    const file = join(base, 'tests/Feature/User.test.ts')
    expect(readFileSync(file, 'utf8')).toContain(`describe('UserTest'`)
    await kernel.handle(['make:test', 'UserTest'])
    expect(output.stderr).toBe('Test already exists.\n')
  })

  test('make:test User --unit writes tests/Unit/User.test.ts', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeTestCommand)
    await kernel.handle(['make:test', 'User', '--unit'])
    expect(existsSync(join(base, 'tests/Unit/User.test.ts'))).toBe(true)
  })

  test('--unit writes under tests/Unit', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeTestCommand)
    await kernel.handle(['make:test', 'Calculator', '--unit'])
    expect(existsSync(join(base, 'tests/Unit/Calculator.test.ts'))).toBe(true)
  })
})
