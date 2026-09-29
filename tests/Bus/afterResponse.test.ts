import { Container, currentContainer, inject } from '@orieljs/container'
import { BusDispatcher, ConsoleKernel } from '@orieljs/contracts'
import { Command, ConsoleServiceProvider, runConsole } from '@orieljs/console'
import { Application } from '@orieljs/foundation'
import { BusServiceProvider, Dispatcher } from '@orieljs/bus'
import { expect, test } from 'vitest'

test('after-response jobs are kept per scope and flushed only in their own scope', async () => {
  const root = new Container()
  Container.setInstance(root)
  const bus = new Dispatcher(root)
  const ran: string[] = []
  const job = (name: string) => ({ handle: () => void ran.push(name) })
  const a = root.createScope()
  const b = root.createScope()
  await a.run(async () => bus.dispatchAfterResponse(job('a')))
  await b.run(async () => bus.dispatchAfterResponse(job('b')))
  await a.run(() => bus.flushAfterResponse())
  expect(ran).toEqual(['a'])
  await b.run(() => bus.flushAfterResponse())
  expect(ran).toEqual(['a', 'b'])
})

test('a command that dispatches after the response runs the job when the app terminates', async () => {
  const ran: string[] = []
  class Notify extends Command {
    override readonly signature = 'notify'
    override handle() {
      inject(BusDispatcher).dispatchAfterResponse({ handle: () => void ran.push('after') })
      return 0
    }
  }
  const app = await Application.configure({ basePath: '/srv/app' })
    .withProviders([BusServiceProvider, ConsoleServiceProvider])
    .create()
  app.make(ConsoleKernel).register(Notify)
  expect(await runConsole(app, ['notify'])).toBe(0)
  expect(ran).toEqual(['after'])
  Container.setInstance(undefined)
})

test('interleaved scopes flush independently and each job runs in its own scope', async () => {
  const root = new Container()
  Container.setInstance(root)
  const bus = new Dispatcher(root)
  const ran: string[] = []
  const seen: Record<string, unknown> = {}
  const job = (name: string) => ({
    handle: () => {
      ran.push(name)
      seen[name] = currentContainer()
    },
  })
  const a = root.createScope()
  const b = root.createScope()
  await a.run(async () => bus.dispatchAfterResponse(job('a')))
  await b.run(async () => bus.dispatchAfterResponse(job('b')))
  await b.run(() => bus.flushAfterResponse())
  await a.run(() => bus.flushAfterResponse())
  expect(ran).toEqual(['b', 'a'])
  expect(seen.a).toBe(a)
  expect(seen.b).toBe(b)
})
