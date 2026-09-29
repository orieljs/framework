import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Command,
  Kernel,
  MakeControllerCommand,
  MakeModelCommand,
  QueuedConsoleInput,
} from '@orieljs/console'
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
  return { kernel, output }
}

describe('MakeModelCommand', () => {
  test('creates a model that imports Model from the framework and declares fillable, with no table name', async () => {
    const { kernel } = makeKernel()
    kernel.register(MakeModelCommand)
    expect(await kernel.handle(['make:model', 'BlogPost'])).toBe(0)
    const file = join(base, 'app/Models/BlogPost.ts')
    expect(existsSync(file)).toBe(true)
    const content = readFileSync(file, 'utf8')
    expect(content).toContain(`import { Model } from '@orieljs/framework'`)
    expect(content).toContain('export class BlogPost extends Model')
    expect(content).toContain('protected override fillable: string[] = []')
    expect(content).not.toContain('table')
  })

  test('--migration calls make:migration only when a component registered it, never crashing when it is absent', async () => {
    const calls: Array<{ name: unknown; create: unknown }> = []
    class FakeMigration extends Command {
      override readonly signature = 'make:migration {name} {--create=}'
      override description = 'fake'
      override handle() {
        calls.push({ name: this.argument('name'), create: this.option('create') })
        return 0
      }
    }

    const { kernel: withoutMigration } = makeKernel()
    withoutMigration.register(MakeModelCommand)
    expect(await withoutMigration.handle(['make:model', 'Post', '--migration'])).toBe(0)
    expect(calls).toHaveLength(0)

    const { kernel: withMigration } = makeKernel()
    withMigration.register(MakeModelCommand, FakeMigration)
    expect(await withMigration.handle(['make:model', 'Post', '--migration', '--force'])).toBe(0)
    expect(calls).toEqual([{ name: 'create_posts_table', create: 'posts' }])
  })

  test('--controller passes --resource/--api through to make:controller, and its output reaches the terminal', async () => {
    const { kernel, output } = makeKernel()
    kernel.register(MakeModelCommand, MakeControllerCommand)
    expect(await kernel.handle(['make:model', 'Post', '--controller', '--api'])).toBe(0)
    const content = readFileSync(join(base, 'app/Http/Controllers/PostController.ts'), 'utf8')
    expect(content).toContain('async index')
    expect(content).not.toContain('async create')
    expect(output.stdout).toContain(`Model [${join(base, 'app/Models/Post.ts')}] created successfully.`)
    expect(output.stdout).toContain(
      `Controller [${join(base, 'app/Http/Controllers/PostController.ts')}] created successfully.`,
    )
  })

  test('a bare make:model without any flag never calls another command', async () => {
    const calls: string[] = []
    class Spy extends Command {
      override readonly signature = 'make:factory {name} {--model=}'
      override description = 'fake'
      override handle() {
        calls.push('called')
        return 0
      }
    }
    const { kernel } = makeKernel()
    kernel.register(MakeModelCommand, Spy)
    await kernel.handle(['make:model', 'Post'])
    expect(calls).toHaveLength(0)
  })

  test('make:model Post -mfc (combined shortcuts) creates the model and calls migration, factory and controller', async () => {
    const migrationCalls: Array<{ name: unknown; create: unknown }> = []
    const factoryCalls: Array<{ name: unknown; model: unknown }> = []

    class FakeMigration extends Command {
      override readonly signature = 'make:migration {name} {--create=}'
      override description = 'fake'
      override handle() {
        migrationCalls.push({ name: this.argument('name'), create: this.option('create') })
        return 0
      }
    }
    class FakeFactory extends Command {
      override readonly signature = 'make:factory {name} {--model=}'
      override description = 'fake'
      override handle() {
        factoryCalls.push({ name: this.argument('name'), model: this.option('model') })
        return 0
      }
    }

    const { kernel } = makeKernel()
    kernel.register(MakeModelCommand, MakeControllerCommand, FakeMigration, FakeFactory)
    expect(await kernel.handle(['make:model', 'Post', '-mfc'])).toBe(0)

    expect(existsSync(join(base, 'app/Models/Post.ts'))).toBe(true)
    expect(migrationCalls).toEqual([{ name: 'create_posts_table', create: 'posts' }])
    expect(factoryCalls).toEqual([{ name: 'PostFactory', model: 'Post' }])
    expect(existsSync(join(base, 'app/Http/Controllers/PostController.ts'))).toBe(true)
  })

  test('--factory passes the full model name, so a nested model keeps its directory', async () => {
    const factoryCalls: Array<{ name: unknown; model: unknown }> = []
    class FakeFactory extends Command {
      override readonly signature = 'make:factory {name} {--model=}'
      override description = 'fake'
      override handle() {
        factoryCalls.push({ name: this.argument('name'), model: this.option('model') })
        return 0
      }
    }
    const { kernel } = makeKernel()
    kernel.register(MakeModelCommand, FakeFactory)
    expect(await kernel.handle(['make:model', 'Admin/Post', '-f'])).toBe(0)
    expect(factoryCalls).toEqual([{ name: 'PostFactory', model: 'Admin/Post' }])
  })
})
