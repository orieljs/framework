import { GeneratorCommand } from './GeneratorCommand'
import { RESOURCE_COLLECTION_STUB, RESOURCE_STUB } from './stubs'

export class MakeResourceCommand extends GeneratorCommand {
  override readonly signature = 'make:resource {name} {--collection} {--force}'
  override description = 'Create a new resource'

  protected override type(): string {
    return 'Http/Resources'
  }

  /** A JsonResource, or a ResourceCollection with --collection or a name ending in Collection, as Laravel's. */
  protected override stub(): string {
    return this.option('collection') || String(this.argument('name')).endsWith('Collection') ? RESOURCE_COLLECTION_STUB : RESOURCE_STUB
  }
}
