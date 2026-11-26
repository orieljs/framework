import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, relative, sep } from 'node:path'
import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { GeneratorCommand } from './GeneratorCommand'
import { addProviderToBootstrap } from './providersFile'
import { PROVIDER_STUB } from './stubs'

export class MakeProviderCommand extends GeneratorCommand {
  override readonly signature = 'make:provider {name} {--force}'
  override description = 'Create a new service provider class'
  protected override type(): string {
    return 'Providers'
  }
  protected override suffix(): string {
    return 'ServiceProvider'
  }
  protected override stub(): string {
    return PROVIDER_STUB
  }

  /** Writes the class, then lists it in bootstrap/providers.ts, as Laravel's make:provider does. */
  override async handle(): Promise<number> {
    const code = await super.handle()
    if (code !== 0) return code
    const rawName = this.argument('name') as string
    const { className } = this.qualifyClass(rawName)
    const file = inject(Application).bootstrapPath('providers.ts')
    const specifier = relative(dirname(file), this.targetPath(rawName).replace(/\.ts$/, ''))
      .split(sep)
      .join('/')
    const source = existsSync(file) ? await readFile(file, 'utf8') : undefined
    const updated = source === undefined ? undefined : addProviderToBootstrap(source, className, specifier.startsWith('.') ? specifier : `./${specifier}`)
    if (updated === undefined) {
      this.warn(
        `Unable to automatically add the provider to bootstrap/providers.ts. Import ${className} from '${specifier}' there and add it to the list.`,
      )
    } else if (updated !== source) {
      await writeFile(file, updated)
    }
    return 0
  }
}
