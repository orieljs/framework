import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Kernel,
  MakeControllerCommand,
  MakeModelCommand,
  MakeRequestCommand,
  QueuedConsoleInput,
  type Command,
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

  test('a name typed with the Controller suffix names the parameter without it: PhotoController -> photo', async () => {
    const { kernel } = makeKernel()
    expect(await kernel.handle(['make:controller', 'PhotoController', '--resource'])).toBe(0)
    const content = readFileSync(join(base, 'app/Http/Controllers/PhotoController.ts'), 'utf8')
    expect(content).toContain('async show(photo: unknown)')
    expect(content).not.toContain('photoController')
    expect(await kernel.handle(['make:controller', 'Admin/BlogPostController', '--api'])).toBe(0)
    expect(readFileSync(join(base, 'app/Http/Controllers/Admin/BlogPostController.ts'), 'utf8')).toContain('async update(blogPost: unknown')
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

describe('make:controller --model, --requests and --invokable (Laravel 12)', () => {
  function kernelWith(...extra: Array<new () => Command>) {
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(MakeControllerCommand, MakeModelCommand, MakeRequestCommand, ...extra)
    return { kernel, output }
  }
  const read = (path: string) => readFileSync(join(base, path), 'utf8')
  const writeModel = (path: string) => {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), 'export class Placeholder {}\n')
  }

  test('--model writes a resource controller whose actions take the model, imported as a type', async () => {
    writeModel('app/Models/Post.ts')
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'PostController', '--model=Post'])).toBe(0)
    expect(read('app/Http/Controllers/PostController.ts')).toBe(`import type { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class PostController extends Controller {
  /** Display a listing of the resource. */
  async index() {
    //
  }

  /** Show the form for creating a new resource. */
  async create() {
    //
  }

  /** Store a newly created resource in storage. */
  async store() {
    //
  }

  /** Display the specified resource. */
  async show(post: Post) {
    //
  }

  /** Show the form for editing the specified resource. */
  async edit(post: Post) {
    //
  }

  /** Update the specified resource in storage. */
  async update(post: Post) {
    //
  }

  /** Remove the specified resource from storage. */
  async destroy(post: Post) {
    //
  }
}
`)
    expect(read('app/Models/Post.ts')).toBe('export class Placeholder {}\n')
  })

  test('--model with --requests makes StorePostRequest and UpdatePostRequest and validates with them', async () => {
    writeModel('app/Models/Post.ts')
    const { kernel, output } = kernelWith()
    expect(await kernel.handle(['make:controller', 'PostController', '-m', 'Post', '-R', '--api'])).toBe(0)
    expect(read('app/Http/Controllers/PostController.ts')).toBe(`import type { Post } from '../../Models/Post'
import { StorePostRequest } from '../Requests/StorePostRequest'
import { UpdatePostRequest } from '../Requests/UpdatePostRequest'
import { Controller } from './Controller'

export class PostController extends Controller {
  /** Display a listing of the resource. */
  async index() {
    //
  }

  /** Store a newly created resource in storage. */
  async store() {
    const data = await StorePostRequest.validate()
    //
  }

  /** Display the specified resource. */
  async show(post: Post) {
    //
  }

  /** Update the specified resource in storage. */
  async update(post: Post) {
    const data = await UpdatePostRequest.validate()
    //
  }

  /** Remove the specified resource from storage. */
  async destroy(post: Post) {
    //
  }
}
`)
    expect(read('app/Http/Requests/StorePostRequest.ts')).toContain('export class StorePostRequest extends FormRequest')
    expect(read('app/Http/Requests/UpdatePostRequest.ts')).toContain('export class UpdatePostRequest extends FormRequest')
    expect(output.stdout).toBe(
      `Request [${join(base, 'app/Http/Requests/StorePostRequest.ts')}] created successfully.\n` +
        `Request [${join(base, 'app/Http/Requests/UpdatePostRequest.ts')}] created successfully.\n` +
        `Controller [${join(base, 'app/Http/Controllers/PostController.ts')}] created successfully.\n`,
    )
  })

  test('--model generates the model when it does not exist yet (Laravel\'s default answer), nested names included', async () => {
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'Admin/PostController', '--model=Admin/BlogPost'])).toBe(0)
    expect(read('app/Models/Admin/BlogPost.ts')).toContain('export class BlogPost extends Model')
    const controller = read('app/Http/Controllers/Admin/PostController.ts')
    expect(controller).toContain(`import type { BlogPost } from '../../../Models/Admin/BlogPost'`)
    expect(controller).toContain(`import { Controller } from '../Controller'`)
    expect(controller).toContain('async show(blogPost: BlogPost)')
  })

  test('a controller that already exists stops before any model or request is generated', async () => {
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'Photo'])).toBe(0)
    const { kernel: again, output } = kernelWith()
    expect(await again.handle(['make:controller', 'Photo', '--model=Photo', '--requests'])).toBe(1)
    expect(output.stderr).toBe('Controller already exists.\n')
    expect(existsSync(join(base, 'app/Models/Photo.ts'))).toBe(false)
    expect(existsSync(join(base, 'app/Http/Requests/StorePhotoRequest.ts'))).toBe(false)
  })

  test('a model name with other characters than letters, digits, _ and / is refused', async () => {
    const { kernel, output } = kernelWith()
    expect(await kernel.handle(['make:controller', 'Photo', '--model=Ph-oto'])).toBe(1)
    expect(output.stderr).toBe('Model name contains invalid characters.\n')
    expect(existsSync(join(base, 'app/Http/Controllers/PhotoController.ts'))).toBe(false)
  })

  test('--invokable (-i) writes a single __invoke() action, also with --api', async () => {
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'ShowDashboard', '-i'])).toBe(0)
    expect(await kernel.handle(['make:controller', 'ShowReport', '--invokable', '--api'])).toBe(0)
    const expected = (name: string) => `import { Controller } from './Controller'

export class ${name} extends Controller {
  /** Handle the incoming request. */
  async __invoke() {
    //
  }
}
`
    expect(read('app/Http/Controllers/ShowDashboardController.ts')).toBe(expected('ShowDashboardController'))
    expect(read('app/Http/Controllers/ShowReportController.ts')).toBe(expected('ShowReportController'))
  })

  test('-r is --resource; --requests without --model changes nothing, as in Laravel', async () => {
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'Photo', '-r', '--requests'])).toBe(0)
    expect(read('app/Http/Controllers/PhotoController.ts')).toContain('async edit(photo: unknown)')
    expect(existsSync(join(base, 'app/Http/Requests/StorePhotoRequest.ts'))).toBe(false)
  })

  const actions = (content: string) =>
    content.split('\n').filter((line) => /^ {2}async (show|edit|update|destroy)\(/.test(line))

  test('a model named with a reserved word gets a parameter name that parses: Case -> caseModel', async () => {
    writeModel('app/Models/Case.ts')
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'CaseController', '--model=Case'])).toBe(0)
    expect(actions(read('app/Http/Controllers/CaseController.ts'))).toEqual([
      '  async show(caseModel: Case) {',
      '  async edit(caseModel: Case) {',
      '  async update(caseModel: Case) {',
      '  async destroy(caseModel: Case) {',
    ])
  })

  test('strict-mode reserved words, arguments and eval get the suffix too; other names are left alone', async () => {
    const { kernel } = kernelWith()
    const names = {
      Package: 'packageModel',
      Interface: 'interfaceModel',
      Arguments: 'argumentsModel',
      Eval: 'evalModel',
      Classroom: 'classroom',
    }
    for (const [model, parameter] of Object.entries(names)) {
      writeModel(`app/Models/${model}.ts`)
      expect(await kernel.handle(['make:controller', `${model}Controller`, `--model=${model}`, '--api'])).toBe(0)
      expect(read(`app/Http/Controllers/${model}Controller.ts`)).toContain(`  async show(${parameter}: ${model}) {`)
    }
  })

  test('a resource controller named with a reserved word gets the same suffix: Class -> classModel', async () => {
    const { kernel } = kernelWith()
    expect(await kernel.handle(['make:controller', 'Class', '--resource'])).toBe(0)
    expect(actions(read('app/Http/Controllers/ClassController.ts'))).toEqual([
      '  async show(classModel: unknown) {',
      '  async edit(classModel: unknown) {',
      '  async update(classModel: unknown) {',
      '  async destroy(classModel: unknown) {',
    ])
  })
})
