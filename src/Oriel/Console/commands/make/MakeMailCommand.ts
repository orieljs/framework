import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { GeneratorCommand, render } from './GeneratorCommand'
import { MAIL_STUB, MAIL_VIEW_STUB } from './stubs'

/**
 * Laravel's make:mail with its view: the mailable renders `mail.<name>` (Laravel's getView() default), written to
 * resources/views as TSX. Laravel writes the view only with --view or --markdown; here it is always written, since a
 * mailable without its view fails on the first send. Oriel has no markdown mail, so there is no --markdown.
 */
export class MakeMailCommand extends GeneratorCommand {
  override readonly signature =
    'make:mail {name} {--force : Create the class even if the mailable already exists} ' +
    '{--view= : The view the mailable renders, as a dotted name (default: mail.<name>)}'
  override description = 'Create a new mailable class'
  protected override type(): string {
    return 'Mail'
  }
  protected override stub(): string {
    return MAIL_STUB
  }
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const name = rawName.split('/').pop()!
    return { view: this.viewName(rawName), subject: Str.title(Str.snake(name, ' ')) }
  }

  override async handle(): Promise<number> {
    const code = await super.handle()
    if (code !== 0) return code
    await this.writeView(this.argument('name') as string)
    return 0
  }

  /** --view, else `mail.` and the name's parts in kebab case: Orders/InvoicePaid → mail.orders.invoice-paid. */
  private viewName(rawName: string): string {
    const option = this.option('view')
    if (typeof option === 'string' && option !== '') return option
    const parts = rawName.split('/').filter(Boolean).map((part) => Str.kebab(Str.studly(part)))
    return ['mail', ...parts].join('.')
  }

  /** Laravel's writeView(): an existing view is reported and left alone, even with --force. */
  private async writeView(rawName: string): Promise<void> {
    const path = inject(Application).resourcePath(join('views', ...this.viewName(rawName).split('.')) + '.tsx')
    if (existsSync(path)) {
      this.error(`View [${path}] already exists.`)
      return
    }
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, render(MAIL_VIEW_STUB, { class: this.qualifyClass(rawName).className }), 'utf8')
    this.info(`View [${path}] created successfully.`)
  }
}
