import { PipelineFactory } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { Hub, PipelineServiceProvider } from '@orieljs/pipeline'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('binds PipelineFactory to a singleton Hub on a real application', async () => {
  const app = new Application('/tmp/oriel-pipeline')
  await app.register(PipelineServiceProvider)
  const factory = app.make(PipelineFactory)
  expect(factory).toBeInstanceOf(Hub)
  expect(app.make(PipelineFactory)).toBe(factory)
  expect(await factory.make<number>().send(1).through([(n, next) => next(n + 1)]).thenReturn()).toBe(2)
})
