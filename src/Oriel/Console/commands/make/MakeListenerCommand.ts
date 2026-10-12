import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { GeneratorCommand } from './GeneratorCommand'
import { LISTENER_STUB, LISTENER_STUB_PLAIN, LISTENER_STUB_QUEUED, LISTENER_STUB_QUEUED_PLAIN } from './stubs'

export class MakeListenerCommand extends GeneratorCommand {
  override readonly signature =
    'make:listener {name} {--e|event= : The event class being listened for} ' +
    '{--queued : Indicates the event listener should be queued} {--force}'
  override description = 'Create a new event listener class'
  protected override type(): string {
    return 'Listeners'
  }
  protected override stub(): string {
    const typed = typeof this.option('event') === 'string'
    if (this.option('queued') === true) return typed ? LISTENER_STUB_QUEUED : LISTENER_STUB_QUEUED_PLAIN
    return typed ? LISTENER_STUB : LISTENER_STUB_PLAIN
  }
  protected override extraPlaceholders(rawName: string): Record<string, string> {
    const event = this.option('event')
    if (typeof event !== 'string') return {}
    const segments = event
      .split('/')
      .filter(Boolean)
      .map((part) => Str.studly(part))
    return {
      event: segments.at(-1) ?? event,
      eventImport: this.importPath(rawName, inject(Application).appPath(['Events', ...segments].join('/'))),
    }
  }
}
