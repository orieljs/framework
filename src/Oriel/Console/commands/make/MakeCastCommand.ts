import { GeneratorCommand } from './GeneratorCommand'
import { CAST_STUB } from './stubs'

export class MakeCastCommand extends GeneratorCommand {
  override readonly signature = 'make:cast {name} {--force}'
  override description = 'Create a new custom cast class'
  protected override type(): string {
    return 'Casts'
  }
  protected override stub(): string {
    return CAST_STUB
  }
}
