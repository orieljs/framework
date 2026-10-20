import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { MODEL_STUB, MODEL_STUB_FACTORY } from './stubs'

export class MakeModelCommand extends GeneratorCommand {
  override readonly signature =
    'make:model {name} ' +
    '{--a|all : Generate a migration, seeder, factory, policy, resource controller, and form request classes for the model} ' +
    '{--c|controller : Create a new controller for the model} ' +
    '{--f|factory : Create a new factory for the model} ' +
    '{--force : Create the class even if the model already exists} ' +
    '{--m|migration : Create a new migration file for the model} ' +
    '{--policy : Create a new policy for the model} ' +
    '{--s|seed : Create a new seeder for the model} ' +
    '{--r|resource : Indicates if the generated controller should be a resource controller} ' +
    '{--api : Indicates if the generated controller should be an API resource controller} ' +
    '{--R|requests : Create new form request classes and use them in the resource controller}'
  override description = 'Create a new model class'

  protected override type(): string {
    return 'Models'
  }
  protected override stub(): string {
    return this.wants('factory') ? MODEL_STUB_FACTORY : MODEL_STUB
  }
  /** The factory make:factory writes for this model (database/factories/<Model>Factory.ts), for the model's type. */
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    if (!this.wants('factory')) return {}
    const factory = `${this.baseName()}Factory`
    return { factory, factoryImport: this.importPath(rawName, inject(Application).databasePath(`factories/${factory}`)) }
  }

  /** Laravel's ModelMakeCommand::handle(): --all turns on every option but --api and --requests' own. */
  override async handle(): Promise<number> {
    const code = await super.handle()
    if (code !== 0) return code

    const name = this.baseName()
    // The model as a class name with its directories ('Admin/blog-post' -> 'Admin/BlogPost'), for the generators below.
    const { directories, className } = this.qualifyClass(String(this.argument('name') ?? ''))
    const model = [...directories, className].join('/')
    const calls: Array<[command: string, parameters: Record<string, unknown>]> = []
    if (this.wants('factory')) calls.push(['make:factory', { name: `${name}Factory`, '--model': model }])
    if (this.wants('migration')) {
      // make:migration belongs to the database component; this is a no-op when it isn't installed.
      const table = Str.snake(Str.plural(name))
      calls.push(['make:migration', { name: `create_${table}_table`, '--create': table }])
    }
    if (this.wants('seed')) calls.push(['make:seeder', { name: `${name}Seeder` }])
    const resource = this.wants('resource')
    const api = this.option('api') === true
    if (this.wants('controller') || resource || api) {
      const options: Record<string, unknown> = {}
      if (resource || api) options['--model'] = model
      if (api) options['--api'] = true
      if (this.wants('requests')) options['--requests'] = true
      calls.push(['make:controller', { name: `${name}Controller`, ...options }])
    } else if (this.option('requests')) {
      calls.push(['make:request', { name: `Store${name}Request` }], ['make:request', { name: `Update${name}Request` }])
    }
    if (this.wants('policy')) calls.push(['make:policy', { name: `${name}Policy`, '--model': model }])
    // Each generator runs, as in Laravel; one that fails makes the command fail (one no component registered is skipped).
    let result = 0
    for (const [command, parameters] of calls) {
      const exit = await this.call(command, parameters)
      if (exit !== undefined && exit !== 0) result = 1
    }
    return result
  }

  /** The option, or --all, which sets factory, seed, migration, controller, policy and resource (and requests). */
  private wants(option: 'factory' | 'migration' | 'seed' | 'controller' | 'policy' | 'resource' | 'requests'): boolean {
    return this.option(option) === true || this.option('all') === true
  }

  /** Laravel's class_basename() of the name, studly: Admin/blog_post → BlogPost. */
  private baseName(): string {
    return Str.studly((this.argument('name') as string).split('/').pop()!)
  }
}
