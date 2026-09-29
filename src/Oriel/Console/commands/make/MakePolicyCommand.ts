import { GeneratorCommand } from './GeneratorCommand'
import { POLICY_STUB } from './stubs'

export class MakePolicyCommand extends GeneratorCommand {
  override readonly signature = 'make:policy {name} {--force}'
  override description = 'Create a new policy class'
  protected override type(): string {
    return 'Policies'
  }
  protected override suffix(): string {
    return 'Policy'
  }
  protected override stub(): string {
    return POLICY_STUB
  }
}
