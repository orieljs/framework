import { Container } from '@orieljs/container'
import { Dispatcher } from '@orieljs/events'
import { beforeEach, describe, expect, test } from 'vitest'

let dispatcher: Dispatcher

beforeEach(() => {
  dispatcher = new Dispatcher(new Container())
})

describe('until()', () => {
  test('returns the first response that is not undefined, and stops calling further listeners', async () => {
    const ran: string[] = []
    dispatcher.listen('post.saving', () => {
      ran.push('a')
      return undefined
    })
    dispatcher.listen('post.saving', () => {
      ran.push('b')
      return 'stop-here'
    })
    dispatcher.listen('post.saving', () => {
      ran.push('c')
      return 'never'
    })
    const result = await dispatcher.until('post.saving', [{}])
    expect(result).toBe('stop-here')
    expect(ran).toEqual(['a', 'b'])
  })

  test('a listener returning false halts and until() returns false (Database cancels creating/saving this way)', async () => {
    const ran: string[] = []
    dispatcher.listen('post.creating', () => {
      ran.push('validate')
      return false
    })
    dispatcher.listen('post.creating', () => {
      ran.push('never')
      return undefined
    })
    const result = await dispatcher.until('post.creating', [{}])
    expect(result).toBe(false)
    expect(ran).toEqual(['validate'])
  })

  test('returns undefined when no listener returns anything', async () => {
    dispatcher.listen('post.saving', () => undefined)
    expect(await dispatcher.until('post.saving', [{}])).toBeUndefined()
  })

  test('matches the exact calls Database makes: until(name, [model]) calling listener(model)', async () => {
    class Post {
      title = 'x'
    }
    const seen: unknown[] = []
    dispatcher.listen('eloquent.creating: Post', (model: Post) => {
      seen.push(model)
      return undefined
    })
    const post = new Post()
    await dispatcher.until('eloquent.creating: Post', [post])
    expect(seen).toEqual([post])
  })
})

describe('propagation stops on a literal false, even in dispatch() (Review Focus #1)', () => {
  test("a false response stops the remaining listeners, and is excluded from dispatch()'s returned responses", async () => {
    const ran: string[] = []
    dispatcher.listen('order.placed', () => {
      ran.push('first')
      return false
    })
    dispatcher.listen('order.placed', () => {
      ran.push('second')
      return 'ok'
    })
    const responses = await dispatcher.dispatch('order.placed', [{}])
    expect(ran).toEqual(['first'])
    expect(responses).toEqual([])
  })

  test('a non-false, non-undefined response does not stop propagation (only a strict === false halts)', async () => {
    const ran: string[] = []
    dispatcher.listen('order.placed', () => {
      ran.push('first')
      return 0
    })
    dispatcher.listen('order.placed', () => {
      ran.push('second')
      return null
    })
    const responses = await dispatcher.dispatch('order.placed', [{}])
    expect(ran).toEqual(['first', 'second'])
    expect(responses).toEqual([0, null])
  })
})
