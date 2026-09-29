import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { GeneratorCommand } from './GeneratorCommand'
import { TEST_STUB } from './stubs'

export class MakeTestCommand extends GeneratorCommand {
  override readonly signature = 'make:test {name} {--unit} {--force}'
  override description = 'Create a new test class'

  protected override type(): string {
    return this.option('unit') ? 'Unit' : 'Feature'
  }
  protected override kind(): string {
    return 'Test'
  }
  protected override suffix(): string {
    return 'Test'
  }
  protected override stub(): string {
    return TEST_STUB
  }
  protected override root(subpath: string): string {
    return inject(Application).basePath(join('tests', subpath))
  }
  protected override fileName(className: string): string {
    // Strip a trailing Test, unless that would leave nothing (make:test Test).
    return `${className.replace(/(?<=.)Test$/, '')}.test.ts`
  }
}
