import { EventDispatcher as EventDispatcherToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Dispatcher, Event, event } from '@orieljs/events'
import { afterEach, expect, test } from 'vitest'

class UserRegistered {
  constructor(public readonly name: string) {}
}

function boot() {
  const container = new Container()
  container.instance(EventDispatcherToken, new Dispatcher(container))
  Container.setInstance(container)
  return container
}

afterEach(() => Container.setInstance(undefined))

test('the Event facade proxies to the resolved EventDispatcher', async () => {
  boot()
  const seen: string[] = []
  Event.listen(UserRegistered, (e: UserRegistered) => seen.push(e.name))
  await Event.dispatch(new UserRegistered('Ann'))
  expect(seen).toEqual(['Ann'])
})

test('Event.getFacadeRoot() returns the bound Dispatcher', () => {
  const container = boot()
  expect(Event.getFacadeRoot()).toBe(container.make(EventDispatcherToken))
})

test('event() dispatches a class event through the current container', async () => {
  boot()
  const seen: string[] = []
  Event.listen(UserRegistered, (e: UserRegistered) => seen.push(e.name))
  await event(new UserRegistered('Bob'))
  expect(seen).toEqual(['Bob'])
})

test('event() dispatches a string event with a payload, spread into the listener', async () => {
  boot()
  const seen: unknown[] = []
  Event.listen('order.shipped', (order: unknown) => seen.push(order))
  await event('order.shipped', [{ id: 1 }])
  expect(seen).toEqual([{ id: 1 }])
})
