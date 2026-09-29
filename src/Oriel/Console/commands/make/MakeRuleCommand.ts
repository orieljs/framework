import { GeneratorCommand } from './GeneratorCommand'
import { RULE_STUB } from './stubs'

export class MakeRuleCommand extends GeneratorCommand {
  override readonly signature = 'make:rule {name} {--force}'
  override description = 'Create a new validation rule'
  protected override type(): string {
    return 'Rules'
  }
  protected override stub(): string {
    return RULE_STUB
  }
}
