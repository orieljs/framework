import { join } from 'node:path'
import {
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  ConsoleKernel as ConsoleKernelToken,
  EventDispatcher as EventDispatcherToken,
  type ClosureCommand,
  type CommandContext,
  type ConsoleKernel,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { CallQueuedListener, Dispatcher, Event, EventServiceProvider } from '@orieljs/events'
import { Application } from '@orieljs/foundation'
import { afterEach, expect, test } from 'vitest'

const fixtures = join(import.meta.dirname, 'fixtures')

afterEach(() => Container.setInstance(undefined))

test('registers an EventDispatcher singleton and merges config/events defaults', async () => {
  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({}))
  await app.register(EventServiceProvider)
  await app.boot()

  const dispatcher = app.make(EventDispatcherToken)
  expect(dispatcher).toBeInstanceOf(Dispatcher)
  expect(app.make(EventDispatcherToken)).toBe(dispatcher) // singleton

  const config = app.make(ConfigRepository)
  expect(config.get('events.discover')).toBe(true)
  expect(config.get('events.listen')).toEqual([])
})

test('app-provided config wins over the package defaults (mergeConfigFrom, shallow)', async () => {
  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({ events: { discover: false } }))
  await app.register(EventServiceProvider)

  const config = app.make(ConfigRepository)
  expect(config.get('events.discover')).toBe(false)
  expect(config.get('events.listen')).toEqual([]) // package default still filled in
})

test('registers CallQueuedListener in ClassRegistry under a namespaced name, from register()', async () => {
  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({}))
  await app.register(EventServiceProvider)

  // Available right after register(), before boot() — so a listener queued from another provider's boot() (which
  // runs before this component's own boot()) still resolves under the namespaced name on both ends.
  const registry = app.make(ClassRegistryToken)
  expect(registry.resolve('Events.CallQueuedListener')).toBe(CallQueuedListener)

  await app.boot()
  expect(registry.resolve('Events.CallQueuedListener')).toBe(CallQueuedListener)
})

test('the events.listen config map registers listeners at boot', async () => {
  class UserRegistered {
    constructor(public readonly name: string) {}
  }
  const seen: string[] = []
  class SendWelcomeEmail {
    handle(event: UserRegistered) {
      seen.push(event.name)
    }
  }

  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({ events: { listen: [[UserRegistered, [SendWelcomeEmail]]] } }))
  await app.register(EventServiceProvider)
  await app.boot()
  Container.setInstance(app)

  await Event.dispatch(new UserRegistered('Ann'))
  expect(seen).toEqual(['Ann'])
})

test('discovers app/Listeners by default, resolved through a real Application', async () => {
  const { SendWelcomeEmail, UserRegistered } = (await import('./fixtures/app/Listeners/SendWelcomeEmail')) as {
    SendWelcomeEmail: { ran: string[] }
    UserRegistered: new (name: string) => object
  }
  SendWelcomeEmail.ran.length = 0

  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({}))
  await app.register(EventServiceProvider)
  await app.boot()
  Container.setInstance(app)

  await Event.dispatch(new UserRegistered('Ann'))
  expect(SendWelcomeEmail.ran).toEqual(['Ann'])
})

test('events.discover = false turns off discovery', async () => {
  const { SendWelcomeEmail, UserRegistered } = (await import('./fixtures/app/Listeners/SendWelcomeEmail')) as {
    SendWelcomeEmail: { ran: string[] }
    UserRegistered: new (name: string) => object
  }
  SendWelcomeEmail.ran.length = 0

  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({ events: { discover: false } }))
  await app.register(EventServiceProvider)
  await app.boot()
  Container.setInstance(app)

  await Event.dispatch(new UserRegistered('Ann'))
  expect(SendWelcomeEmail.ran).toEqual([])
})

/** A mutable local shape for the fake ClosureCommand below — `ClosureCommand.description` itself is readonly. */
interface FakeClosureCommand {
  signature: string
  description: string
  handle: () => unknown
  purpose: (description: string) => FakeClosureCommand
}

/**
 * A minimal fake ConsoleKernel.command(): captures the raw handler (so a test can call it with any `this`) and
 * returns a ClosureCommand-shaped object whose purpose() records the description onto it.
 */
function fakeKernel(): {
  kernel: Pick<ConsoleKernel, 'command'>
  commands: ClosureCommand[]
  handlers: Array<(this: CommandContext, ...args: unknown[]) => unknown>
} {
  const commands: ClosureCommand[] = []
  const handlers: Array<(this: CommandContext, ...args: unknown[]) => unknown> = []
  const kernel: Pick<ConsoleKernel, 'command'> = {
    command: (signature, handler) => {
      handlers.push(handler)
      const command: FakeClosureCommand = {
        signature,
        description: '',
        handle: () => handler.call(command as unknown as CommandContext),
        purpose(description) {
          command.description = description
          return command
        },
      }
      commands.push(command as unknown as ClosureCommand)
      return command as unknown as ClosureCommand
    },
  }
  return { kernel, commands, handlers }
}

test('registers event:list with a description when a ConsoleKernel is bound, and boots fine without one', async () => {
  const { kernel, commands } = fakeKernel()

  const withKernel = new Application(fixtures)
  withKernel.instance(ConfigRepository, new Repository({ events: { discover: false } }))
  withKernel.instance(ConsoleKernelToken, kernel as ConsoleKernel)
  await withKernel.register(EventServiceProvider)
  await withKernel.boot()
  expect(commands.map((c) => c.signature)).toEqual(['event:list'])
  expect(commands[0]!.description).toBe("List the application's events and listeners")

  const withoutKernel = new Application(fixtures)
  withoutKernel.instance(ConfigRepository, new Repository({ events: { discover: false } }))
  await withoutKernel.register(EventServiceProvider)
  await expect(withoutKernel.boot()).resolves.toBeUndefined()
})

test('the event:list handler prints each registered event and its listener count', async () => {
  const { kernel, handlers } = fakeKernel()

  const app = new Application(fixtures)
  app.instance(ConfigRepository, new Repository({ events: { discover: false } }))
  app.instance(ConsoleKernelToken, kernel as ConsoleKernel)
  await app.register(EventServiceProvider)
  await app.boot()

  app.make(EventDispatcherToken).listen('user.created', () => undefined)

  const printed: string[] = []
  const fakeCommand = { line: (message: string) => printed.push(message) } as unknown as CommandContext
  const exitCode = await handlers[0]!.call(fakeCommand)

  expect(exitCode).toBe(0)
  expect(printed).toEqual(['  user.created 1 listener'])
})
