import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { MODEL_STUB } from './stubs'

export class MakeModelCommand extends GeneratorCommand {
  override readonly signature =
    'make:model {name} {--m|migration} {--f|factory} {--s|seed} {--c|controller} {--resource} {--api} {--force}'
  override description = 'Create a new model class'

  protected override type(): string {
    return 'Models'
  }
  protected override stub(): string {
    return MODEL_STUB
  }

  override async handle(): Promise<number> {
    const code = await super.handle()
    if (code !== 0) return code

    const name = (this.argument('name') as string).split('/').pop()!
    const tableName = Str.snake(Str.plural(name))

    if (this.option('migration')) {
      // make:migration belongs to the database component; this is a no-op when it isn't installed.
      await this.call('make:migration', { name: `create_${tableName}_table`, '--create': tableName })
    }
    if (this.option('factory')) {
      await this.call('make:factory', { name: `${name}Factory`, '--model': this.argument('name') })
    }
    if (this.option('seed')) {
      await this.call('make:seeder', { name: `${name}Seeder` })
    }
    if (this.option('controller')) {
      const options: Record<string, unknown> = {}
      if (this.option('resource')) options['--resource'] = true
      if (this.option('api')) options['--api'] = true
      await this.call('make:controller', { name: `${name}Controller`, ...options })
    }
    return 0
  }
}
