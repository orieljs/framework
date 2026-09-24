import { setTimeout as sleep } from 'node:timers/promises'
import { Container as ContainerToken, token } from '@orieljs/contracts'
import { BindingResolutionError, CircularDependencyError, Container, ContainerNotAvailableError, currentContainer, inject } from '@orieljs/container'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const RequestId = token<number>('Test.RequestId')
class PerRequest { id = Math.random() }

let root: Container
beforeEach(() => { root = new Container() })
afterEach(() => Container.setInstance(undefined))

describe('scopes', () => {
  test('scoped bindings are shared within a scope and differ across scopes', () => {
    root.scoped(PerRequest)
    const s1 = root.createScope()
    const s2 = root.createScope()
    expect(s1.make(PerRequest)).toBe(s1.make(PerRequest))
    expect(s1.make(PerRequest)).not.toBe(s2.make(PerRequest))
  })

  test('singletons are shared across scopes', () => {
    root.singleton(PerRequest)
    expect(root.createScope().make(PerRequest)).toBe(root.createScope().make(PerRequest))
  })

  test('instance() on a scope does not leak to the root or to siblings', () => {
    const s1 = root.createScope()
    s1.instance(RequestId, 1)
    expect(s1.make(RequestId)).toBe(1)
    expect(root.bound(RequestId)).toBe(false)
    expect(() => root.createScope().make(RequestId)).toThrow()
  })

  test('registering bindings on a scope throws and leaves the root untouched', () => {
    const scope = root.createScope()
    const message = (method: string) =>
      `Cannot register bindings on a request scope (${method}). Register them on the application in a service provider; use instance() for per-request values.`
    expect(() => scope.bind(PerRequest)).toThrow(message('bind'))
    expect(() => scope.singleton(PerRequest)).toThrow(message('singleton'))
    expect(() => scope.scoped(PerRequest)).toThrow(message('scoped'))
    expect(() => scope.extend(PerRequest, (p) => p)).toThrow(message('extend'))
    expect(() => scope.resolving(PerRequest, () => {})).toThrow(message('resolving'))
    expect(root.bound(PerRequest)).toBe(false)
  })

  test('resolving() on a scope throws, so simulated requests cannot pile callbacks onto the root', () => {
    let calls = 0
    root.resolving(PerRequest, () => { calls++ })
    for (let i = 0; i < 3; i++) {
      const scope = root.createScope()
      expect(() => scope.resolving(PerRequest, () => { calls++ })).toThrow(/request scope \(resolving\)/)
      scope.make(PerRequest)
    }
    expect(calls).toBe(3)
    root.make(PerRequest)
    expect(calls).toBe(4)
  })

  test('instance() and forgetInstance() stay allowed and scope-local', () => {
    const scope = root.createScope()
    scope.instance(RequestId, 9)
    expect(scope.make(RequestId)).toBe(9)
    scope.forgetInstance(RequestId)
    expect(scope.bound(RequestId)).toBe(false)
    expect(root.bound(RequestId)).toBe(false)
  })

  test('nested scopes see their parent scope\'s instances, but not the other way round', () => {
    const Inner = token<string>('Test.Inner')
    const outer = root.createScope()
    outer.instance(RequestId, 1)
    const inner = outer.createScope()
    expect(inner.make(RequestId)).toBe(1)
    expect(inner.bound(RequestId)).toBe(true)
    expect(inner.resolved(RequestId)).toBe(true)
    inner.instance(Inner, 'x')
    expect(inner.make(Inner)).toBe('x')
    expect(outer.bound(Inner)).toBe(false)
    expect(outer.resolved(Inner)).toBe(false)
    expect(root.bound(RequestId)).toBe(false)
    expect(root.resolved(RequestId)).toBe(false)
    expect(() => outer.make(Inner)).toThrow(BindingResolutionError)
  })

  test('resolving a scoped binding on the root throws instead of caching it globally', () => {
    root.scoped(PerRequest)
    expect(() => root.make(PerRequest)).toThrow(BindingResolutionError)
    expect(() => root.make(PerRequest)).toThrow(/resolved outside a scope/)
  })

  test('a singleton that injects a scoped service fails loudly and does not leak across scopes', () => {
    class Cache { perRequest = inject(PerRequest) }
    root.scoped(PerRequest)
    root.singleton(Cache)
    const s1 = root.createScope()
    const s2 = root.createScope()
    expect(() => s1.make(Cache)).toThrow(/resolved outside a scope/)
    expect(s1.make(PerRequest)).not.toBe(s2.make(PerRequest))
  })
})

describe('inject()', () => {
  test('field initializers resolve from the container constructing the object', () => {
    class Controller { requestId = inject(RequestId) }
    const scope = root.createScope()
    scope.instance(RequestId, 42)
    expect(scope.make(Controller).requestId).toBe(42)
  })

  test('singletons are built by the root, so they cannot capture scoped instances', () => {
    class Cache { requestId = inject(RequestId) }
    root.singleton(Cache)
    const scope = root.createScope()
    scope.instance(RequestId, 1)
    expect(() => scope.make(Cache)).toThrow(/Test\.RequestId/)
  })

  test('circular field injection names the chain', () => {
    class A { b: unknown = inject(B) }
    class B { a: unknown = inject(A) }
    expect(() => root.make(A)).toThrow(CircularDependencyError)
    expect(() => root.make(A)).toThrow('A -> B -> A')
  })

  test('run() makes the container current across awaits and timers', async () => {
    const scope = root.createScope()
    scope.instance(RequestId, 7)
    const seen = await scope.run(async () => {
      await sleep(1)
      const a = inject(RequestId)
      const b = await new Promise<number>((resolve) => setTimeout(() => resolve(inject(RequestId)), 1))
      return [a, b]
    })
    expect(seen).toEqual([7, 7])
  })

  test('falls back to the global instance', () => {
    root.instance(RequestId, 5)
    Container.setInstance(root)
    expect(inject(RequestId)).toBe(5)
    expect(currentContainer()).toBe(root)
  })

  test('the Container class and token resolve to the scope inside run(), and to the root outside', () => {
    const scope = root.createScope()
    expect(scope.run(() => inject(Container))).toBe(scope)
    expect(scope.run(() => inject(ContainerToken))).toBe(scope)
    expect(root.make(Container)).toBe(root)
    expect(root.make(ContainerToken)).toBe(root)
    Container.setInstance(root)
    expect(inject(Container)).toBe(root)
  })

  test('throws ContainerNotAvailableError with a hint when nothing is current (Review Focus #5)', () => {
    expect(() => inject(RequestId)).toThrow(ContainerNotAvailableError)
    expect(() => inject(RequestId)).toThrow(/module top level/)
  })
})

describe('concurrency (Review Focus #1)', () => {
  test('overlapping requests never see each other\'s scope', async () => {
    root.scoped(PerRequest)
    const handle = (id: number, delayMs: number) => {
      const scope = root.createScope()
      scope.instance(RequestId, id)
      return scope.run(async () => {
        const first = inject(RequestId)
        const obj1 = inject(PerRequest)
        await sleep(delayMs)
        const second = inject(RequestId)
        const obj2 = inject(PerRequest)
        return { first, second, same: obj1 === obj2, obj: obj1 }
      })
    }
    const results = await Promise.all([handle(1, 30), handle(2, 5), handle(3, 15), handle(4, 0)])
    results.forEach((r, i) => {
      expect(r.first).toBe(i + 1)
      expect(r.second).toBe(i + 1)
      expect(r.same).toBe(true)
    })
    expect(new Set(results.map((r) => r.obj)).size).toBe(4)
  })
})
