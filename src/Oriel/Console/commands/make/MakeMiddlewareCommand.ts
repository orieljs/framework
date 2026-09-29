import { GeneratorCommand } from './GeneratorCommand'
import { MIDDLEWARE_STUB } from './stubs'

export class MakeMiddlewareCommand extends GeneratorCommand {
  override readonly signature = 'make:middleware {name} {--force}'
  override description = 'Create a new middleware class'
  protected override type(): string {
    return 'Http/Middleware'
  }
  protected override stub(): string {
    return MIDDLEWARE_STUB
  }
}
