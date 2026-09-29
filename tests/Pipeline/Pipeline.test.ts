import { token, type PipeNext } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { BasePipeline, Hub } from '@orieljs/pipeline'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const Greeting = token<string>('Test.Pipeline.Greeting')

class Greet {
  private readonly greeting = inject(Greeting)
  async handle(name: string, next: PipeNext<string>, punctuation = '') {
    return next(`${this.greeting} ${name}${punctuation}`)
  }
}

class Shout {
  async process(text: string, next: PipeNext<string>) {
    return next(text.toUpperCase())
  }
}

describe('BasePipeline', () => {
  test('runs closure pipes in order around the destination', async () => {
    const calls: string[] = []
    const result = await new BasePipeline<string>()
      .send('a')
      .through([
        async (value, next) => {
          calls.push('first:before')
          const out = await next(`${value}b`)
          calls.push('first:after')
          return out
        },
        async (value, next) => {
          calls.push('second')
          return next(`${value}c`)
        },
      ])
      .then((value) => {
        calls.push(`destination:${value}`)
        return value.length
      })
    expect(result).toBe(3)
    expect(calls).toEqual(['first:before', 'second', 'destination:abc', 'first:after'])
  })

  test('thenReturn() returns the final passable, and pipe() appends to through()', async () => {
    const result = await new BasePipeline<number>()
      .send(1)
      .through([(n, next) => next(n + 1)])
      .pipe((n, next) => next(n * 10))
      .thenReturn()
    expect(result).toBe(20)
  })

  test('a pipe can short-circuit by not calling next', async () => {
    let reached = false
    const result = await new BasePipeline<string>()
      .send('x')
      .through([() => 'stopped'])
      .then(() => {
        reached = true
        return 'destination'
      })
    expect(result).toBe('stopped')
    expect(reached).toBe(false)
  })

  test('class pipes are built by the current container, so inject() sees the request scope', async () => {
    const root = new Container()
    const scope = root.createScope()
    scope.instance(Greeting, 'Hello')
    const result = await scope.run(() => new BasePipeline<string>(root).send('Ann').through([Greet]).thenReturn())
    expect(result).toBe('Hello Ann')
  })

  test('via() changes the method called on class pipes', async () => {
    const result = await new BasePipeline<string>(new Container()).send('hi').through([Shout]).via('process').thenReturn()
    expect(result).toBe('HI')
  })

  test('string pipes are resolved by the caller and receive their parameters after next', async () => {
    const root = new Container()
    root.instance(Greeting, 'Hi')
    const seen: Array<[string, string[]]> = []
    const pipeline = new BasePipeline<string>(root, (name, parameters) => {
      seen.push([name, parameters])
      return Greet
    })
    const result = await root.run(() => pipeline.send('Bo').through(['greet:!']).thenReturn())
    expect(result).toBe('Hi Bo!')
    expect(seen).toEqual([['greet', ['!']]])
  })

  test('resolveStringsUsing() can return a closure pipe', async () => {
    const result = await new BasePipeline<number>()
      .resolveStringsUsing((_name, parameters) => (n: number, next: PipeNext<number>) => next(n + Number(parameters[0])))
      .send(1)
      .through(['add:41'])
      .thenReturn()
    expect(result).toBe(42)
  })

  test('string pipes without a resolver fail with a clear error', async () => {
    await expect(new BasePipeline<string>().send('x').through(['throttle:60,1']).thenReturn()).rejects.toThrow(
      /Cannot resolve the pipe \[throttle:60,1\]: string pipes need a resolver/,
    )
  })

  test('a class pipe without the via method fails with a clear error', async () => {
    await expect(new BasePipeline<string>(new Container()).send('x').through([Shout]).thenReturn()).rejects.toThrow(
      'Pipe [Shout] has no [handle] method.',
    )
  })

  test('errors thrown by pipes and by the destination reject then()', async () => {
    await expect(
      new BasePipeline<string>().send('x').through([() => { throw new Error('pipe failed') }]).thenReturn(),
    ).rejects.toThrow('pipe failed')
    await expect(new BasePipeline<string>().send('x').then(() => { throw new Error('destination failed') })).rejects.toThrow(
      'destination failed',
    )
  })
})

describe('Hub', () => {
  test('makes a fresh pipeline each time', async () => {
    const hub = new Hub(new Container())
    const first = hub.make<number>()
    const second = hub.make<number>()
    expect(first).not.toBe(second)
    expect(await first.send(2).through([(n, next) => next(n * 2)]).thenReturn()).toBe(4)
    expect(await second.send(2).thenReturn()).toBe(2)
  })
})
