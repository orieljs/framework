import type { BusDispatcher as BusDispatcherContract, CacheManager as CacheManagerContract, ConsoleKernel as ConsoleKernelContract, Job, Lock } from '@orieljs/contracts'
import { BusDispatcher, CacheManager, ConsoleKernel, Schedule } from '@orieljs/contracts'
import { Dispatcher } from '@orieljs/bus'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, QueuedConsoleInput, ScheduleImpl, ScheduleRunCommand } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

/** A container whose console kernel exits with `code` and whose bus records what it ran. */
function app(code = 0) {
  const container = new Container()
  container.instance(ConsoleKernel, { handle: async () => code } as unknown as ConsoleKernelContract)
  container.instance(BusDispatcher, { dispatchSync: (job: Job & { result?: unknown }) => job.result, dispatch: async () => undefined } as unknown as BusDispatcherContract)
  return container
}

/** Records the hooks and the event, in the order they ran. */
function recorder() {
  const order: string[] = []
  const hook = (name: string) => async () => {
    await Promise.resolve()
    order.push(name)
  }
  return { order, hook }
}

describe('before, after, then, onSuccess and onFailure', () => {
  test('before runs first, then the event, then every after hook in the order they were added', async () => {
    const { order, hook } = recorder()
    const event = new ScheduleImpl()
      .call(() => void order.push('event'))
      .before(hook('before'))
      .after(hook('after'))
      .onSuccess(hook('success'))
      .onFailure(hook('failure'))
      .then(hook('then'))
    await app().run(() => event.run())
    expect(order).toEqual(['before', 'event', 'after', 'success', 'then'])
  })

  test('a closure that throws: the after hooks and onFailure run, then the error goes on', async () => {
    const { order, hook } = recorder()
    const boom = new Error('boom')
    const event = new ScheduleImpl()
      .call(() => {
        throw boom
      })
      .onSuccess(hook('success'))
      .onFailure(hook('failure'))
      .after(hook('after'))
    await expect(app().run(() => event.run())).rejects.toBe(boom)
    expect(order).toEqual(['failure', 'after'])
  })

  test('a closure that returns false has failed, as in Laravel', async () => {
    const { order, hook } = recorder()
    const closure = new ScheduleImpl().call(() => false).name('cleanup').onFailure(hook('closure failed'))
    await expect(app().run(() => closure.run())).rejects.toThrow('cleanup returned false.')
    expect(order).toEqual(['closure failed'])
  })

  test('a job whose handler returns false has failed', async () => {
    const { order, hook } = recorder()
    const container = app()
    container.instance(BusDispatcher, new Dispatcher(container))
    class SendReports implements Job {
      handle(): boolean {
        order.push('handled')
        return false
      }
    }
    const job = new ScheduleImpl().job(new SendReports()).onFailure(hook('job failed')).onSuccess(hook('job ok'))
    await expect(container.run(() => job.run())).rejects.toThrow('SendReports returned false.')
    expect(order).toEqual(['handled', 'job failed'])
  })

  test('a command succeeds when it exits 0 and fails otherwise', async () => {
    const { order, hook } = recorder()
    const ok = new ScheduleImpl().command('reports:send').onSuccess(hook('sent')).onFailure(hook('not sent'))
    await app(0).run(() => ok.run())
    const failing = new ScheduleImpl().command('reports:send').onSuccess(hook('sent')).onFailure(hook('not sent'))
    await expect(app(2).run(() => failing.run())).rejects.toThrow('"reports:send" exited with code 2.')
    expect(order).toEqual(['sent', 'not sent'])
  })

  test('nothing runs when a filter or the overlap lock stops the event', async () => {
    const { order, hook } = recorder()
    const filtered = new ScheduleImpl().call(() => void order.push('event')).when(() => false).before(hook('before')).after(hook('after'))
    await app().run(() => filtered.run())
    const container = app()
    const held = new Set<string>()
    container.instance(CacheManager, {
      lock: (name: string): Lock => ({
        get: async () => (held.has(name) ? false : (held.add(name), true)),
        block: async () => true,
        release: async () => held.delete(name),
        forceRelease: async () => void held.delete(name),
        owner: () => 'test',
      }),
    } as unknown as CacheManagerContract)
    const locked = new ScheduleImpl().call(() => void order.push('event')).name('locked').withoutOverlapping().before(hook('before')).after(hook('after'))
    held.add(locked.mutexName())
    await container.run(() => locked.run())
    expect(order).toEqual([])
  })

  test('a before hook that throws stops the event and the after hooks, and releases the overlap lock', async () => {
    const { order, hook } = recorder()
    const container = app()
    const held = new Set<string>()
    container.instance(CacheManager, {
      lock: (name: string): Lock => ({
        get: async () => (held.has(name) ? false : (held.add(name), true)),
        block: async () => true,
        release: async () => held.delete(name),
        forceRelease: async () => void held.delete(name),
        owner: () => 'test',
      }),
    } as unknown as CacheManagerContract)
    const event = new ScheduleImpl()
      .call(() => void order.push('event'))
      .name('guarded')
      .withoutOverlapping()
      .before(() => {
        throw new Error('not now')
      })
      .after(hook('after'))
    await expect(container.run(() => event.run())).rejects.toThrow('not now')
    expect(order).toEqual([])
    expect(held.size).toBe(0)
  })
})

test('schedule:run reports a failure once its hooks have run', async () => {
  const container = app()
  const schedule = new ScheduleImpl()
  container.instance(Schedule, schedule)
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(container, { output, input: new QueuedConsoleInput() })
  const order: string[] = []
  schedule
    .call(() => false)
    .everyMinute()
    .name('prune')
    .onFailure(() => void order.push('alerted'))
  kernel.register(ScheduleRunCommand)
  expect(await kernel.handle(['schedule:run'])).toBe(0)
  expect(order).toEqual(['alerted'])
  expect(output.stderr).toContain('prune returned false.')
})
