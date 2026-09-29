import { GeneratorCommand } from './GeneratorCommand'
import { OBSERVER_STUB } from './stubs'

export class MakeObserverCommand extends GeneratorCommand {
  override readonly signature = 'make:observer {name} {--force}'
  override description = 'Create a new observer class'
  protected override type(): string {
    return 'Observers'
  }
  protected override suffix(): string {
    return 'Observer'
  }
  protected override stub(): string {
    return OBSERVER_STUB
  }
}
