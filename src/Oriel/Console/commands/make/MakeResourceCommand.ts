import { GeneratorCommand } from './GeneratorCommand'
import { RESOURCE_COLLECTION_STUB, RESOURCE_STUB } from './stubs'

export class MakeResourceCommand extends GeneratorCommand {
  override readonly signature = 'make:resource {name} {--collection} {--force}'
  override description = 'Create a new resource transformer class'

  protected override type(): string {
    return 'Http/Resources'
  }
  protected override stub(): string {
    return this.option('collection') ? RESOURCE_COLLECTION_STUB : RESOURCE_STUB
  }
}
