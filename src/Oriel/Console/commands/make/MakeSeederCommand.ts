import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { GeneratorCommand } from './GeneratorCommand'
import { SEEDER_STUB } from './stubs'

export class MakeSeederCommand extends GeneratorCommand {
  override readonly signature = 'make:seeder {name} {--force}'
  override description = 'Create a new seeder class'
  protected override type(): string {
    return 'seeders'
  }
  protected override suffix(): string {
    return 'Seeder'
  }
  protected override stub(): string {
    return SEEDER_STUB
  }
  protected override root(subpath: string): string {
    return inject(Application).databasePath(subpath)
  }
}
