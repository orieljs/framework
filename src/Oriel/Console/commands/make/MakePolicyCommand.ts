import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { POLICY_STUB, POLICY_STUB_MODEL } from './stubs'

export class MakePolicyCommand extends GeneratorCommand {
  override readonly signature =
    'make:policy {name} {--m|model= : The model that the policy applies to} {--force : Create the class even if the policy already exists}'
  override description = 'Create a new policy class'
  protected override type(): string {
    return 'Policies'
  }
  protected override suffix(): string {
    return 'Policy'
  }
  protected override stub(): string {
    return this.modelSegments(this.option('model')) ? POLICY_STUB_MODEL : POLICY_STUB
  }

  /**
   * Laravel's replaceModel(): the model from app/Models and the app's User model (app/Models/User, the skeleton's
   * auth model); the model's parameter is named `model` when the model is the User, so the two don't clash.
   */
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const segments = this.modelSegments(this.option('model'))
    if (!segments) return {}
    const model = segments.at(-1)!
    const modelPath = this.modelPath(segments)
    const userPath = this.modelPath(['User'])
    const modelImport = `import type { ${model} } from '${this.importPath(rawName, modelPath)}'\n`
    const userImport = `import type { User } from '${this.importPath(rawName, userPath)}'\n`
    return {
      model,
      modelVariable: Str.camel(model) === 'user' ? 'model' : Str.camel(model),
      imports: modelPath === userPath ? modelImport : modelImport + userImport,
    }
  }
}
