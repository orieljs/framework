import { join } from 'node:path'
import { Container } from '@orieljs/container'
import { discoverListeners, Dispatcher } from '@orieljs/events'
import { ClassRegistry } from '@orieljs/support'
import { beforeEach, describe, expect, test } from 'vitest'

const fixtureApp = join(import.meta.dirname, 'fixtures/app')
const fixtureListeners = join(fixtureApp, 'Listeners')

let dispatcher: Dispatcher
let registry: ClassRegistry

beforeEach(() => {
  dispatcher = new Dispatcher(new Container())
  registry = new ClassRegistry()
})

describe('discoverListeners()', () => {
  test('imports every file, registers listener classes in ClassRegistry, and returns their names', async () => {
    const names = await discoverListeners(fixtureListeners, dispatcher, registry)
    expect([...names].sort()).toEqual(['LogUserEvents', 'SendWelcomeEmail'])
    expect(registry.has('SendWelcomeEmail')).toBe(true)
    expect(registry.has('LogUserEvents')).toBe(true)
  })

  test('a class-event listener discovered this way actually runs when its event is dispatched', async () => {
    const { SendWelcomeEmail, UserRegistered } = (await import('./fixtures/app/Listeners/SendWelcomeEmail')) as {
      SendWelcomeEmail: { ran: string[] }
      UserRegistered: new (name: string) => object
    }
    SendWelcomeEmail.ran.length = 0
    await discoverListeners(fixtureListeners, dispatcher, registry)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(SendWelcomeEmail.ran).toEqual(['Ann'])
  })

  test('a listener with an array listensTo (a class and a string) is registered for both', async () => {
    const { LogUserEvents } = (await import('./fixtures/app/Listeners/LogEvents')) as { LogUserEvents: { ran: unknown[] } }
    const { UserRegistered } = (await import('./fixtures/app/Listeners/SendWelcomeEmail')) as {
      UserRegistered: new (name: string) => object
    }
    LogUserEvents.ran.length = 0
    await discoverListeners(fixtureListeners, dispatcher, registry)
    await dispatcher.dispatch(new UserRegistered('Bob'))
    await dispatcher.dispatch('user.deleted', ['user-9'])
    expect(LogUserEvents.ran).toEqual(['Bob', 'user-9'])
  })

  test('an export with no listensTo field is skipped, not treated as a listener', async () => {
    const names = await discoverListeners(fixtureListeners, dispatcher, registry)
    expect(names).not.toContain('helper')
  })

  test('a missing directory returns an empty list instead of throwing', async () => {
    expect(await discoverListeners(join(fixtureApp, 'Nope'), dispatcher, registry)).toEqual([])
  })

  test('calling discoverListeners() twice on the same dispatcher does not register duplicate listeners (Review Focus #5)', async () => {
    const { SendWelcomeEmail, UserRegistered } = (await import('./fixtures/app/Listeners/SendWelcomeEmail')) as {
      SendWelcomeEmail: { ran: string[] }
      UserRegistered: new (name: string) => object
    }
    SendWelcomeEmail.ran.length = 0
    await discoverListeners(fixtureListeners, dispatcher, registry)
    await discoverListeners(fixtureListeners, dispatcher, registry) // e.g. a worker process re-importing app/Listeners
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(SendWelcomeEmail.ran).toEqual(['Ann']) // not ['Ann', 'Ann']
  })
})
