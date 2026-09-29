import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { MAIL_STUB } from './stubs'

export class MakeMailCommand extends GeneratorCommand {
  override readonly signature = 'make:mail {name} {--force}'
  override description = 'Create a new mailable class'
  protected override type(): string {
    return 'Mail'
  }
  protected override stub(): string {
    return MAIL_STUB
  }
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const name = rawName.split('/').pop()!
    return { view: Str.kebab(name), subject: Str.title(Str.snake(name, ' ')) }
  }
}
