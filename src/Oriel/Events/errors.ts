import type { OrielError } from '@orieljs/contracts'

export class InvalidListenerError extends Error implements OrielError {
  readonly kind = 'Server' as const
  override readonly name = 'InvalidListenerError'
  constructor(event: string) {
    super(
      `The listener registered for [${event}] is not a function, a class with a handle() method, ` +
        `or a [Class, 'method'] tuple.`,
    )
  }
}

export class EventsNeedBusDispatcherError extends Error implements OrielError {
  readonly kind = 'Server' as const
  override readonly name = 'EventsNeedBusDispatcherError'
  constructor(listenerName: string) {
    super(`[${listenerName}] is a queued listener, but no BusDispatcher is bound. Register the BusServiceProvider.`)
  }
}

export class EventsNeedClassRegistryError extends Error implements OrielError {
  readonly kind = 'Server' as const
  override readonly name = 'EventsNeedClassRegistryError'
  constructor(listenerName: string) {
    super(`[${listenerName}] is a queued listener, but no ClassRegistry is bound.`)
  }
}
