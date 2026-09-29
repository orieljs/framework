import { GeneratorCommand } from './GeneratorCommand'
import { JOB_STUB, JOB_STUB_SYNC } from './stubs'

export class MakeJobCommand extends GeneratorCommand {
  override readonly signature = 'make:job {name} {--sync : Indicates that the job should be synchronous} {--force}'
  override description = 'Create a new job class'
  protected override type(): string {
    return 'Jobs'
  }
  protected override stub(): string {
    return this.option('sync') ? JOB_STUB_SYNC : JOB_STUB
  }
}
