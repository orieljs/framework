import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, MakeControllerCommand, QueuedConsoleInput } from '@orieljs/console'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let base: string
let app: Container

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-console-'))
  app = new Container()
  app.instance(Application, { appPath: (p = '') => join(base, 'app', p) } as unknown as Application)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

function makeKernel() {
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  kernel.register(MakeControllerCommand)
  return { kernel, output }
}

describe('MakeControllerCommand', () => {
  test('a plain controller extends the app Controller and has no action methods', async () => {
    const { kernel } = makeKernel()
    expect(await kernel.handle(['make:controller', 'Photo'])).toBe(0)
    const content = readFileSync(join(base, 'app/Http/Controllers/PhotoController.ts'), 'utf8')
    expect(content).toContain(`import { Controller } from './Controller'`)
    expect(content).toContain('export class PhotoController extends Controller')
    expect(content).not.toContain('async index')
  })

  test('a nested controller imports the base Controller from the parent folder', async () => {
    const { kernel } = makeKernel()
    expect(await kernel.handle(['make:controller', 'Admin/Photo', '--resource'])).toBe(0)
    const content = readFileSync(join(base, 'app/Http/Controllers/Admin/PhotoController.ts'), 'utf8')
    expect(content).toContain(`import { Controller } from '../Controller'`)
  })

  test('--resource adds all seven resource methods, with a camelCase parameter name', async () => {
    const { kernel } = makeKernel()
    await kernel.handle(['make:controller', 'Photo', '--resource'])
    const content = readFileSync(join(base, 'app/Http/Controllers/PhotoController.ts'), 'utf8')
    for (const method of ['index', 'create', 'store', 'show', 'edit', 'update', 'destroy']) {
      expect(content).toContain(`async ${method}`)
    }
    expect(content).toContain('photo:')
  })

  test('--api adds five methods, without create/edit', async () => {
    const { kernel } = makeKernel()
    await kernel.handle(['make:controller', 'Photo', '--api'])
    const content = readFileSync(join(base, 'app/Http/Controllers/PhotoController.ts'), 'utf8')
    for (const method of ['index', 'store', 'show', 'update', 'destroy']) expect(content).toContain(`async ${method}`)
    expect(content).not.toContain('async create')
    expect(content).not.toContain('async edit')
  })
})
