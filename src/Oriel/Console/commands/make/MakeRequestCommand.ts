import { GeneratorCommand } from './GeneratorCommand'
import { REQUEST_STUB } from './stubs'

export class MakeRequestCommand extends GeneratorCommand {
  override readonly signature = 'make:request {name} {--force}'
  override description = 'Create a new form request class'
  protected override type(): string {
    return 'Http/Requests'
  }
  protected override suffix(): string {
    return 'Request'
  }
  protected override stub(): string {
    return REQUEST_STUB
  }
}
