import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import {
  CONTROLLER_STUB,
  CONTROLLER_STUB_API,
  CONTROLLER_STUB_INVOKABLE,
  CONTROLLER_STUB_MODEL,
  CONTROLLER_STUB_MODEL_API,
  CONTROLLER_STUB_RESOURCE,
} from './stubs'

/** Laravel's parseModel(): a model name is letters, digits, `_` and `/` (or `\`) only. */
const INVALID_MODEL_NAME = /[^A-Za-z0-9_/\\]/

/** The words a parameter can't be named: JavaScript's reserved words and strict mode's (a class body is strict). */
const RESERVED_WORDS = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export extends false finally for ' +
    'function if import in instanceof new null return super switch this throw true try typeof var void while with ' +
    'yield let static implements interface package private protected public await arguments eval'
  ).split(' '),
)

/** A class name as an action's parameter name: 'BlogPost' -> 'blogPost'; a reserved word gets 'Model': 'caseModel'. */
function parameterName(name: string): string {
  const camel = Str.camel(name)
  return RESERVED_WORDS.has(camel) ? `${camel}Model` : camel
}

export class MakeControllerCommand extends GeneratorCommand {
  override readonly signature =
    'make:controller {name} {--api : Exclude the create and edit methods from the controller} ' +
    '{--force : Create the class even if the controller already exists} ' +
    '{--i|invokable : Generate a single method, invokable controller class} ' +
    '{--m|model= : Generate a resource controller for the given model} ' +
    '{--r|resource : Generate a resource controller class} ' +
    '{--R|requests : Generate FormRequest classes for store and update}'
  override description = 'Create a new controller class'

  protected override type(): string {
    return 'Http/Controllers'
  }
  protected override suffix(): string {
    return 'Controller'
  }

  /** Laravel's getStub(): --model, else --invokable, else --resource; --api picks the variant without create/edit. */
  protected override stub(): string {
    const api = this.option('api') === true
    if (this.modelSegments(this.option('model'))) return api ? CONTROLLER_STUB_MODEL_API : CONTROLLER_STUB_MODEL
    if (this.option('invokable')) return CONTROLLER_STUB_INVOKABLE
    if (this.option('resource') || api) return api ? CONTROLLER_STUB_API : CONTROLLER_STUB_RESOURCE
    return CONTROLLER_STUB
  }

  override async handle(): Promise<number> {
    const model = this.option('model')
    if (typeof model === 'string' && INVALID_MODEL_NAME.test(model)) {
      this.error('Model name contains invalid characters.')
      return 1
    }
    return super.handle()
  }

  /**
   * With --model: the model is generated when app/Models has no file for it (Laravel asks, and --no-interaction
   * takes its default, yes), then with --requests the Store and Update form requests, as Laravel's buildClass().
   */
  protected override async prepare(): Promise<void> {
    const segments = this.modelSegments(this.option('model'))
    if (!segments) return
    if (!existsSync(`${this.modelPath(segments)}.ts`)) await this.call('make:model', { name: segments.join('/') })
    if (this.option('requests')) {
      const model = segments.at(-1)!
      await this.call('make:request', { name: `Store${model}Request` })
      await this.call('make:request', { name: `Update${model}Request` })
    }
  }

  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const placeholders: Record<string, string> = {
      // `PhotoController` names the parameter `photo`, as `Photo` does.
      variable: parameterName(rawName.split('/').pop()!.replace(/(?<=.)Controller$/, '')),
      // The app's base controller (app/Http/Controllers/Controller.ts, from the skeleton), as in Laravel 11.
      controllerImport: this.importPath(rawName, join(this.root(this.type()), 'Controller')),
    }
    const segments = this.modelSegments(this.option('model'))
    if (!segments) return placeholders
    const model = segments.at(-1)!
    placeholders.model = model
    placeholders.modelVariable = parameterName(model)
    placeholders.modelImport = this.importPath(rawName, this.modelPath(segments))
    if (this.option('requests')) {
      const requests = this.root('Http/Requests')
      const store = `Store${model}Request`
      const update = `Update${model}Request`
      placeholders.requestImports =
        `import { ${store} } from '${this.importPath(rawName, join(requests, store))}'\n` +
        `import { ${update} } from '${this.importPath(rawName, join(requests, update))}'\n`
      placeholders.storeValidated = `    const data = await ${store}.validate()\n`
      placeholders.updateValidated = `    const data = await ${update}.validate()\n`
    }
    return placeholders
  }
}
