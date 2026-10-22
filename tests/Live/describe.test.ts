import { Component, Computed, describeComponent, Locked } from '@orieljs/live'
import { expect, test } from 'vitest'

class Posts extends Component {
  title = ''
  count = 0
  @Locked id = 1
  _draft = ''

  @Computed
  get total(): number {
    return this.count * 2
  }

  save(): void {}
  _helper(): void {}
  #secret(): void {}
  mount(): void {}
  updated(): void {}
  updatedTitle(): void {}
  render(): string {
    this.#secret()
    return ''
  }
}

test("a component's actions and properties are what the browser may call and set", () => {
  expect(describeComponent(Posts)).toEqual({ actions: ['save'], properties: ['count', 'title'] })
})

test('describing a component runs none of its hooks', () => {
  let mounted = false
  class Counter extends Component {
    n = 0
    mount(): void {
      mounted = true
    }
    increment(): void {}
    decrement(): void {}
    render(): string {
      return ''
    }
  }
  expect(describeComponent(Counter)).toEqual({ actions: ['decrement', 'increment'], properties: ['n'] })
  expect(mounted).toBe(false)
})
