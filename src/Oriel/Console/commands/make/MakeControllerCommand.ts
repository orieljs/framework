import { join } from 'node:path'
import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { CONTROLLER_STUB, CONTROLLER_STUB_API, CONTROLLER_STUB_RESOURCE } from './stubs'

export class MakeControllerCommand extends GeneratorCommand {
  override readonly signature = 'make:controller {name} {--resource} {--api} {--force}'
  override description = 'Create a new controller class'

  protected override type(): string {
    return 'Http/Controllers'
  }
  protected override suffix(): string {
    return 'Controller'
  }
  protected override stub(): string {
    if (this.option('api')) return CONTROLLER_STUB_API
    if (this.option('resource')) return CONTROLLER_STUB_RESOURCE
    return CONTROLLER_STUB
  }
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    return {
      variable: Str.camel(rawName.split('/').pop()!),
      // The app's base controller (app/Http/Controllers/Controller.ts, from the skeleton), as in Laravel 11.
      controllerImport: this.importPath(rawName, join(this.root(this.type()), 'Controller')),
    }
  }
}
