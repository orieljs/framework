import {
  ClassRegistry,
  ConfigRepository,
  ConsoleKernel,
  EventDispatcher,
  type Class,
  type CommandContext,
  type Listener,
} from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { CallQueuedListener } from './CallQueuedListener'
import { discoverListeners } from './discover'
import { Dispatcher } from './Dispatcher'
import type { ListenerTuple } from './listeners'

/**
 * `config('events.listen')`'s shape. Laravel's EventServiceProvider::$listen is a PHP array keyed by FQCN string
 * constants; TypeScript object keys must be strings, so a real class reference can't be a plain-object key without
 * losing type safety. This is a list of [event, listeners] pairs instead, so either side can be a class reference:
 *   [[UserRegistered, [SendWelcomeEmail]], ['order.shipped', [NotifyWarehouse]]]
 */
export type EventListenMap = Array<[Class<unknown> | string, Array<Listener<unknown> | ListenerTuple<unknown>>]>

export class EventServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom({ discover: true, listen: [] as EventListenMap }, 'events')
    this.app.singleton(EventDispatcher, (container) => new Dispatcher(container))
    // Registered here, not in boot() — a queued listener firing during an earlier provider's boot() must never
    // auto-register CallQueuedListener under the plain 'CallQueuedListener' name before this explicit, namespaced
    // registration runs.
    this.app.make(ClassRegistry).register(CallQueuedListener, 'Events.CallQueuedListener')
  }

  override async boot(): Promise<void> {
    const dispatcher = this.app.make(EventDispatcher) as Dispatcher
    const registry = this.app.make(ClassRegistry)

    const config = this.app.make(ConfigRepository)
    for (const [event, listeners] of config.get<EventListenMap>('events.listen', [])) {
      for (const listener of listeners) dispatcher.listen(event as never, listener as never)
    }

    if (config.get<boolean>('events.discover', true)) {
      await discoverListeners(this.app.appPath('Listeners'), dispatcher, registry)
    }

    if (this.app.bound(ConsoleKernel)) {
      const kernel = this.app.make(ConsoleKernel)
      kernel
        .command('event:list', function (this: CommandContext) {
          const rows = dispatcher.registeredEvents()
          if (rows.length === 0) {
            this.line('No events are registered.')
            return 0
          }
          for (const row of rows) this.line(`  ${row.event} ${row.listeners} ${row.listeners === 1 ? 'listener' : 'listeners'}`)
          return 0
        })
        .purpose("List the application's events and listeners")
    }
  }
}
