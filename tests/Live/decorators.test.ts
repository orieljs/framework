import { Computed, Locked, On } from '@orieljs/live'
import { expect, test } from 'vitest'
import { computedOf, listenersOf, lockedOf } from '../../src/Oriel/Live/metadata'

class Base {
  @Locked id = 1
  price = 2

  @On('saved')
  refresh() {}

  @Computed
  get total() {
    return this.price * 2
  }
}

class Derived extends Base {
  static listeners = { deleted: 'refresh' }
  static locked = ['owner']
  owner = 'ann'

  @On('saved')
  log() {}

  @Locked
  purge() {}
}

test('Symbol.metadata is installed once @orieljs/live loads', () => {
  expect((Symbol as { metadata?: symbol }).metadata).toBe(Symbol.for('Symbol.metadata'))
})

test('@On, @Locked and @Computed are recorded per class', () => {
  expect(listenersOf(Base)).toEqual({ saved: ['refresh'] })
  expect([...lockedOf(Base)]).toEqual(['id'])
  expect([...computedOf(Base)]).toEqual(['total'])
})

test('a subclass inherits its parent metadata and adds to it without changing the parent', () => {
  expect(listenersOf(Derived)).toEqual({ saved: ['refresh', 'log'], deleted: ['refresh'] })
  expect([...lockedOf(Derived)].sort()).toEqual(['id', 'owner', 'purge'])
  expect(listenersOf(Base)).toEqual({ saved: ['refresh'] })
  expect([...lockedOf(Base)]).toEqual(['id'])
})

test('an override decorated with the same @On again is listed once', () => {
  class Parent {
    @On('saved')
    handle() {}
  }
  class Child extends Parent {
    @On('saved')
    override handle() {}
  }
  expect(listenersOf(Child).saved).toEqual(['handle'])
  expect(listenersOf(Parent).saved).toEqual(['handle'])
})

test('@Computed caches the getter per instance', () => {
  const calls: number[] = []
  class Cart {
    price = 3
    @Computed
    get total() {
      calls.push(this.price)
      return this.price * 2
    }
  }
  const cart = new Cart()
  expect(cart.total).toBe(6)
  cart.price = 4
  expect(cart.total).toBe(6)
  expect(new Cart().total).toBe(6)
  expect(calls).toEqual([3, 3])
})

test('static listeners, locked and computed merge down the class chain', () => {
  class Parent {
    static listeners = { saved: 'refresh', deleted: 'refresh' }
    static locked = ['id']
    static computed = ['total']
  }
  class Child extends Parent {
    static override listeners = { saved: 'log', deleted: 'refresh' }
    static override locked = ['owner']
    static override computed = ['summary']
  }
  class Grandchild extends Child {
    static override locked = ['team']
  }

  expect(listenersOf(Child)).toEqual({ saved: ['refresh', 'log'], deleted: ['refresh'] })
  expect([...lockedOf(Child)].sort()).toEqual(['id', 'owner'])
  expect([...computedOf(Child)].sort()).toEqual(['summary', 'total'])
  expect(listenersOf(Grandchild)).toEqual({ saved: ['refresh', 'log'], deleted: ['refresh'] })
  expect([...lockedOf(Grandchild)].sort()).toEqual(['id', 'owner', 'team'])
  expect([...computedOf(Grandchild)].sort()).toEqual(['summary', 'total'])

  expect(listenersOf(Parent)).toEqual({ saved: ['refresh'], deleted: ['refresh'] })
  expect([...lockedOf(Parent)]).toEqual(['id'])
  expect([...computedOf(Parent)]).toEqual(['total'])
})
