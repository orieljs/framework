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
  MakeFactoryCommand,
  MakeModelCommand,
  MakePolicyCommand,
  MakeRequestCommand,
  MakeSeederCommand,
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
    databasePath: (p = '') => join(base, 'database', p),
  } as unknown as Application)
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

describe('make:model -a, -r, -R, --api and --policy (Laravel 12)', () => {
  /** Every command make:model calls, with a fake make:migration that records its calls (Database's is real). */
  function kernelWithGenerators() {
    const calls: string[] = []
    class FakeMigration extends Command {
      override readonly signature = 'make:migration {name} {--create=}'
      override description = 'fake'
      override handle() {
        calls.push(`make:migration ${String(this.argument('name'))} --create=${String(this.option('create'))}`)
        return 0
      }
    }
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(MakeModelCommand, MakeControllerCommand, MakeFactoryCommand, MakeSeederCommand, MakePolicyCommand, MakeRequestCommand, FakeMigration)
    return { kernel, output, calls }
  }
  const read = (path: string) => readFileSync(join(base, path), 'utf8')
  const created = (output: BufferedConsoleOutput) =>
    output.stdout
      .trim()
      .split('\n')
      .map((line) => line.replace(`${base}/`, '').replace(/^(\w+) \[(.+)\] created successfully\.$/, '$1 $2'))

  test('-mcr: the migration, then a resource controller for the model', async () => {
    const { kernel, output, calls } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-mcr'])).toBe(0)
    expect(calls).toEqual(['make:migration create_posts_table --create=posts'])
    expect(created(output)).toEqual(['Model app/Models/Post.ts', 'Controller app/Http/Controllers/PostController.ts'])
    const controller = read('app/Http/Controllers/PostController.ts')
    expect(controller).toContain(`import type { Post } from '../../Models/Post'`)
    expect(controller).toContain('async edit(post: Post)')
  })

  test('-a: factory, migration, seeder, form requests, resource controller and policy, in Laravel\'s order', async () => {
    const { kernel, output, calls } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-a'])).toBe(0)
    expect(calls).toEqual(['make:migration create_posts_table --create=posts'])
    expect(created(output)).toEqual([
      'Model app/Models/Post.ts',
      'Factory database/factories/PostFactory.ts',
      'Seeder database/seeders/PostSeeder.ts',
      'Request app/Http/Requests/StorePostRequest.ts',
      'Request app/Http/Requests/UpdatePostRequest.ts',
      'Controller app/Http/Controllers/PostController.ts',
      'Policy app/Policies/PostPolicy.ts',
    ])
    expect(read('app/Http/Controllers/PostController.ts')).toContain('const data = await UpdatePostRequest.validate()')
    expect(read('app/Policies/PostPolicy.ts')).toContain('update(_user: User, _post: Post): boolean')
  })

  test('with -f (or -a) the model declares its factory, as Laravel\'s HasFactory', async () => {
    const { kernel } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-f'])).toBe(0)
    expect(read('app/Models/Post.ts')).toBe(`import { Model, type HasFactory } from '@orieljs/framework'
import type PostFactory from '../../database/factories/PostFactory'

export class Post extends Model {
  declare static factory: HasFactory<PostFactory>

  protected override fillable: string[] = []
}
`)
    expect(await kernel.handle(['make:model', 'Admin/Report', '-a'])).toBe(0)
    expect(read('app/Models/Admin/Report.ts')).toContain(`import type ReportFactory from '../../../database/factories/ReportFactory'`)
    expect(read('app/Http/Controllers/ReportController.ts')).toContain(`import type { Report } from '../../Models/Admin/Report'`)
    expect(read('app/Policies/ReportPolicy.ts')).toContain(`import type { Report } from '../Models/Admin/Report'`)
  })

  test('a name in kebab case makes the model, and its controller and policy for the studly class', async () => {
    const { kernel, output } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'blog-post', '-r', '--policy'])).toBe(0)
    expect(created(output)).toEqual(['Model app/Models/BlogPost.ts', 'Controller app/Http/Controllers/BlogPostController.ts', 'Policy app/Policies/BlogPostPolicy.ts'])
    expect(read('app/Http/Controllers/BlogPostController.ts')).toContain(`import type { BlogPost } from '../../Models/BlogPost'`)
  })

  test('a sub-generator that fails makes make:model fail', async () => {
    const { kernel } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Note', '-c'])).toBe(0)
    rmSync(join(base, 'app/Models/Note.ts'))
    // The model is made again; its controller already exists, so make:controller refuses.
    expect(await kernel.handle(['make:model', 'Note', '-c'])).toBe(1)
  })

  test('-r or --api alone still makes the controller, for the model; -c alone makes a plain one', async () => {
    const { kernel } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-r'])).toBe(0)
    expect(read('app/Http/Controllers/PostController.ts')).toContain('async create()')
    expect(await kernel.handle(['make:model', 'Photo', '--api'])).toBe(0)
    const api = read('app/Http/Controllers/PhotoController.ts')
    expect(api).toContain('async show(photo: Photo)')
    expect(api).not.toContain('async create()')
    expect(await kernel.handle(['make:model', 'Tag', '-c'])).toBe(0)
    expect(read('app/Http/Controllers/TagController.ts')).not.toContain('async index()')
  })

  test('-R without a controller makes the two form requests; --policy makes the policy for the model', async () => {
    const { kernel, output } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-R', '--policy'])).toBe(0)
    expect(created(output)).toEqual([
      'Model app/Models/Post.ts',
      'Request app/Http/Requests/StorePostRequest.ts',
      'Request app/Http/Requests/UpdatePostRequest.ts',
      'Policy app/Policies/PostPolicy.ts',
    ])
  })

  test('-p is not an option (Laravel\'s --pivot is not offered)', async () => {
    const { kernel, output } = kernelWithGenerators()
    expect(await kernel.handle(['make:model', 'Post', '-p'])).toBe(1)
    expect(output.stderr).toContain('The "-p" option does not exist.')
  })
})

describe('make:policy --model (Laravel 12)', () => {
  function kernel() {
    const output = new BufferedConsoleOutput()
    const instance = new Kernel(app, { output, input: new QueuedConsoleInput() })
    instance.register(MakePolicyCommand)
    return instance
  }

  test('writes every ability, typed with the user and the model, each denying until it is written', async () => {
    expect(await kernel().handle(['make:policy', 'PostPolicy', '--model=Post'])).toBe(0)
    expect(readFileSync(join(base, 'app/Policies/PostPolicy.ts'), 'utf8')).toBe(`import type { Post } from '../Models/Post'
import type { User } from '../Models/User'

export class PostPolicy {
  /** Determine whether the user can view any models. */
  viewAny(_user: User): boolean {
    return false
  }

  /** Determine whether the user can view the model. */
  view(_user: User, _post: Post): boolean {
    return false
  }

  /** Determine whether the user can create models. */
  create(_user: User): boolean {
    return false
  }

  /** Determine whether the user can update the model. */
  update(_user: User, _post: Post): boolean {
    return false
  }

  /** Determine whether the user can delete the model. */
  delete(_user: User, _post: Post): boolean {
    return false
  }

  /** Determine whether the user can restore the model. */
  restore(_user: User, _post: Post): boolean {
    return false
  }

  /** Determine whether the user can permanently delete the model. */
  forceDelete(_user: User, _post: Post): boolean {
    return false
  }
}
`)
  })

  test('a policy for the User model imports it once and names the second parameter model, as Laravel', async () => {
    expect(await kernel().handle(['make:policy', 'UserPolicy', '-m', 'User'])).toBe(0)
    const content = readFileSync(join(base, 'app/Policies/UserPolicy.ts'), 'utf8')
    expect(content.startsWith(`import type { User } from '../Models/User'\n\nexport class UserPolicy {`)).toBe(true)
    expect(content).toContain('update(_user: User, _model: User): boolean')
  })
})
