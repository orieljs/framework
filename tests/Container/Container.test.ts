import { token } from '@orieljs/contracts'
import { BindingResolutionError, CircularDependencyError, Container } from '@orieljs/container'
import { beforeEach, describe, expect, test } from 'vitest'

interface Clock { now(): number }
const Clock = token<Clock>('Test.Clock')
class Service { value = Math.random() }

let c: Container
beforeEach(() => { c = new Container() })

describe('resolution', () => {
  test('unbound classes are constructed with no args, fresh each time', () => {
    const a = c.make(Service)
    expect(a).toBeInstanceOf(Service)
    expect(c.make(Service)).not.toBe(a)
  })

  test('bind() with a factory returns a new instance each time', () => {
    c.bind(Clock, () => ({ now: () => 1 }))
    expect(c.make(Clock).now()).toBe(1)
    expect(c.make(Clock)).not.toBe(c.make(Clock))
  })

  test('bind() with a class', () => {
    class FixedClock implements Clock { now() { return 7 } }
    c.bind(Clock, FixedClock)
    expect(c.make(Clock)).toBeInstanceOf(FixedClock)
  })

  test('the factory receives the container', () => {
    c.bind(Clock, (container) => ({ now: () => (container === c ? 1 : 0) }))
    expect(c.make(Clock).now()).toBe(1)
  })

  test('singleton() returns the same instance', () => {
    c.singleton(Service)
    expect(c.make(Service)).toBe(c.make(Service))
  })

  test('instance() registers an existing object and returns it', () => {
    const clock = { now: () => 3 }
    expect(c.instance(Clock, clock)).toBe(clock)
    expect(c.make(Clock)).toBe(clock)
  })

  test('unbound tokens throw BindingResolutionError naming the token', () => {
    expect(() => c.make(Clock)).toThrow(BindingResolutionError)
    expect(() => c.make(Clock)).toThrow(/Test\.Clock/)
    try { c.make(Clock) } catch (e) { expect((e as BindingResolutionError).kind).toBe('BindingResolution') }
  })

  test('bind() without a concrete requires a class', () => {
    expect(() => c.bind(Clock)).toThrow(TypeError)
  })

  test('rebinding drops the cached singleton', () => {
    c.singleton(Clock, () => ({ now: () => 1 }))
    c.make(Clock)
    c.singleton(Clock, () => ({ now: () => 2 }))
    expect(c.make(Clock).now()).toBe(2)
  })
})

describe('introspection + hooks', () => {
  test('bound() and resolved()', () => {
    expect(c.bound(Clock)).toBe(false)
    c.bind(Clock, () => ({ now: () => 1 }))
    expect(c.bound(Clock)).toBe(true)
    expect(c.resolved(Clock)).toBe(false)
    c.make(Clock)
    expect(c.resolved(Clock)).toBe(true)
  })

  test('extend() decorates every resolution, before resolving() callbacks', () => {
    const order: string[] = []
    c.bind(Clock, () => ({ now: () => 1 }))
    c.extend(Clock, (clock) => { order.push('extend'); return { now: () => clock.now() + 10 } })
    c.resolving(Clock, () => order.push('resolving'))
    expect(c.make(Clock).now()).toBe(11)
    expect(order).toEqual(['extend', 'resolving'])
  })

  test('extend() applies immediately to an existing shared instance', () => {
    c.instance(Clock, { now: () => 1 })
    c.extend(Clock, (clock) => ({ now: () => clock.now() + 1 }))
    expect(c.make(Clock).now()).toBe(2)
  })

  test('forgetInstance() forces a rebuild of a singleton', () => {
    c.singleton(Service)
    const first = c.make(Service)
    c.forgetInstance(Service)
    expect(c.make(Service)).not.toBe(first)
  })
})

describe('circular dependencies (Review Focus #2)', () => {
  test('throws CircularDependencyError naming the whole chain', () => {
    const A = token<unknown>('Test.A')
    const B = token<unknown>('Test.B')
    c.bind(A, (x) => x.make(B))
    c.bind(B, (x) => x.make(A))
    expect(() => c.make(A)).toThrow(CircularDependencyError)
    expect(() => c.make(A)).toThrow('Test.A -> Test.B -> Test.A')
  })

  test('the building stack is cleaned up after an error', () => {
    const A = token<unknown>('Test.A')
    c.bind(A, () => { throw new Error('boom') })
    expect(() => c.make(A)).toThrow('boom')
    c.bind(A, () => 'ok')
    expect(c.make(A)).toBe('ok')
  })

  test('exposes the chain as an array', () => {
    const A = token<unknown>('Test.A')
    const B = token<unknown>('Test.B')
    c.bind(A, (x) => x.make(B))
    c.bind(B, (x) => x.make(A))
    try { c.make(A); expect.unreachable() } catch (e) {
      expect((e as CircularDependencyError).chain).toEqual(['Test.A', 'Test.B', 'Test.A'])
    }
  })

  test('the container still works after a circular error', () => {
    const A = token<unknown>('Test.A')
    const B = token<unknown>('Test.B')
    c.bind(A, (x) => x.make(B))
    c.bind(B, (x) => x.make(A))
    expect(() => c.make(A)).toThrow(CircularDependencyError)
    c.bind(B, () => 'b')
    expect(c.make(A)).toBe('b')
  })
})

describe('global instance', () => {
  test('setInstance / getInstance', () => {
    Container.setInstance(c)
    expect(Container.getInstance()).toBe(c)
    Container.setInstance(undefined)
    expect(Container.getInstance()).toBeUndefined()
  })
})
