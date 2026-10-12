import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { COMMAND_STUB } from './stubs'

/** Laravel's make:command: the class is named as given (no suffix), in app/Console/Commands. */
export class MakeCommandCommand extends GeneratorCommand {
  /** --command sets the generated signature; without it, Laravel's `app:` plus the kebab-cased class name is used. */
  override readonly signature = 'make:command {name} {--command=} {--force}'
  override description = 'Create a new Artisan command'
  protected override type(): string {
    return 'Console/Commands'
  }
  protected override stub(): string {
    return COMMAND_STUB
  }
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const option = this.option('command')
    const className = this.qualifyClass(rawName).className
    return {
      signature: typeof option === 'string' ? option : `app:${Str.kebab(className)}`,
    }
  }
}
