import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { FACTORY_STUB } from './stubs'

export class MakeFactoryCommand extends GeneratorCommand {
  override readonly signature = 'make:factory {name} {--m|model= : The name of the model} {--force}'
  override description = 'Create a new factory class'
  protected override type(): string {
    return 'factories'
  }
  protected override suffix(): string {
    return 'Factory'
  }
  protected override stub(): string {
    return FACTORY_STUB
  }
  protected override root(subpath: string): string {
    return inject(Application).databasePath(subpath)
  }
  /** The model comes from --model, else from the name (UserFactory → User), and is imported from app/Models. */
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const option = this.option('model')
    const modelName = typeof option === 'string' ? option : this.qualifyClass(rawName).className.replace(/Factory$/, '')
    const segments = modelName
      .split('/')
      .filter(Boolean)
      .map((part) => Str.studly(part))
    return {
      model: segments.at(-1) ?? modelName,
      modelImport: this.importPath(rawName, inject(Application).appPath(['Models', ...segments].join('/'))),
    }
  }
}
