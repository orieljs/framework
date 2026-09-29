import { GeneratorCommand } from './GeneratorCommand'
import { EVENT_STUB } from './stubs'

export class MakeEventCommand extends GeneratorCommand {
  override readonly signature = 'make:event {name} {--force}'
  override description = 'Create a new event class'
  protected override type(): string {
    return 'Events'
  }
  protected override stub(): string {
    return EVENT_STUB
  }
}
