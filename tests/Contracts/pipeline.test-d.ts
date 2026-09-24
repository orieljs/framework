import { PipelineFactory, type Pipe, type Pipeline, type Token } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

class Trim { async handle(input: string, next: (input: string) => Promise<unknown>) { return next(input.trim()) } }

test('then() infers the destination result type', () => {
  const pipeline = {} as Pipeline<string>
  expectTypeOf(pipeline.send('x').then((s) => s.length)).toEqualTypeOf<Promise<number>>()
  expectTypeOf(pipeline.then(async (s) => ({ s }))).toEqualTypeOf<Promise<{ s: string }>>()
  expectTypeOf(pipeline.thenReturn()).toEqualTypeOf<Promise<string>>()
})

test('pipes can be closures, classes or string aliases, and the builder chains', () => {
  const pipeline = {} as Pipeline<string>
  const closure: Pipe<string> = (input, next) => next(input.toUpperCase())
  expectTypeOf(pipeline.through([closure, Trim, 'throttle:60,1'])).toEqualTypeOf<Pipeline<string>>()
  expectTypeOf(pipeline.pipe(Trim).via('process')).toEqualTypeOf<Pipeline<string>>()
})

test('the factory token makes typed pipelines', () => {
  expectTypeOf(PipelineFactory).toEqualTypeOf<Token<PipelineFactory>>()
  expectTypeOf<PipelineFactory['make']>().returns.toEqualTypeOf<Pipeline<unknown>>()
  const factory = {} as PipelineFactory
  expectTypeOf(factory.make<number>()).toEqualTypeOf<Pipeline<number>>()
})
