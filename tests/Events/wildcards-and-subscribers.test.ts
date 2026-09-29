import type { EventDispatcher } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Dispatcher } from '@orieljs/events'
import { beforeEach, describe, expect, test } from 'vitest'

let dispatcher: Dispatcher

beforeEach(() => {
  dispatcher = new Dispatcher(new Container())
})

describe('wildcards', () => {
  test("'user.*' matches 'user.created' but not 'order.created'", async () => {
    const seen: unknown[] = []
    dispatcher.listen('user.*', (name, payload) => seen.push([name, payload]))
    await dispatcher.dispatch('user.created', [{ id: 1 }])
    await dispatcher.dispatch('order.created', [{ id: 2 }])
    expect(seen).toEqual([['user.created', [{ id: 1 }]]])
  })

  test('an exact listener and a matching wildcard both run, exact first, each with its own calling convention', async () => {
    const calls: unknown[] = []
    dispatcher.listen('user.created', (user) => calls.push(['exact', user]))
    dispatcher.listen('user.*', (name, payload) => calls.push(['wildcard', name, payload]))
    const user = { id: 7 }
    await dispatcher.dispatch('user.created', [user])
    expect(calls).toEqual([
      ['exact', user],
      ['wildcard', 'user.created', [user]],
    ])
  })

  test('hasListeners() is true for an event only covered by a wildcard pattern', () => {
    expect(dispatcher.hasListeners('user.created')).toBe(false)
    dispatcher.listen('user.*', () => undefined)
    expect(dispatcher.hasListeners('user.created')).toBe(true)
  })

  test('forget() removes a wildcard pattern', async () => {
    const seen: string[] = []
    dispatcher.listen('user.*', () => seen.push('ran'))
    dispatcher.forget('user.*')
    await dispatcher.dispatch('user.created')
    expect(seen).toEqual([])
  })

  test('until() honours wildcards too, with the same (eventName, payload) calling convention', async () => {
    dispatcher.listen('user.*', (_name, payload) => (payload as unknown[])[0])
    const result = await dispatcher.until('user.created', ['value'])
    expect(result).toBe('value')
  })
})

describe('subscribers', () => {
  test('a subscriber that calls events.listen() itself inside subscribe()', async () => {
    const seen: string[] = []
    class UserEventSubscriber {
      subscribe(events: EventDispatcher): void {
        events.listen('user.registered', () => seen.push('registered'))
        events.listen('user.deleted', () => seen.push('deleted'))
      }
    }
    dispatcher.subscribe(UserEventSubscriber)
    await dispatcher.dispatch('user.registered')
    await dispatcher.dispatch('user.deleted')
    expect(seen).toEqual(['registered', 'deleted'])
  })

  test('a subscriber that returns an event => method map is registered automatically', async () => {
    const seen: string[] = []
    class UserEventSubscriber {
      subscribe() {
        return { 'user.registered': 'onRegistered', 'user.deleted': ['onDeleted', 'audit'] }
      }
      onRegistered() {
        seen.push('registered')
      }
      onDeleted() {
        seen.push('deleted')
      }
      audit() {
        seen.push('audit')
      }
    }
    dispatcher.subscribe(UserEventSubscriber)
    await dispatcher.dispatch('user.registered')
    await dispatcher.dispatch('user.deleted')
    expect(seen).toEqual(['registered', 'deleted', 'audit'])
  })
})
