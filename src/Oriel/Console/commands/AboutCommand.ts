import { availableParallelism } from 'node:os'
import { Application, ConfigRepository } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { bootWarnings } from '@orieljs/support'
import { Command } from '../Command'

export class AboutCommand extends Command {
  override readonly signature = 'about'
  override description = 'Display basic information about your application'

  override handle(): number {
    const app = inject(Application)
    const container = currentContainer()
    const config = container?.bound(ConfigRepository) ? container.make(ConfigRepository) : undefined
    const read = (key: string, fallback: unknown): unknown => (config ? config.get(key, fallback) : fallback)

    this.table(
      ['Property', 'Value'],
      [
        ['Application Name', String(read('app.name', 'Oriel'))],
        ['Oriel Version', app.version],
        ['Node Version', process.version],
        ['Environment', app.environment()],
        ['Debug Mode', String(read('app.debug', false))],
        ['URL', String(read('app.url', '(none)'))],
        // A running server is another process: this is what `serve --workers=auto` starts on this machine.
        ['Workers (serve --workers=auto)', String(availableParallelism())],
      ],
    )
    for (const warning of bootWarnings(app)) this.warn(warning)
    return 0
  }
}
