import type { CacheManager as CacheManagerContract, ConsoleKernel as ConsoleKernelContract, Lock } from '@orieljs/contracts'
import { CacheManager, ConsoleKernel, EventDispatcher, ExceptionHandler, Schedule } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ScheduledTaskFailed, ScheduledTaskFinished, ScheduledTaskSkipped, ScheduledTaskStarting, ScheduleImpl, type ScheduledEventImpl } from '@orieljs/console'
import { Dispatcher } from '@orieljs/events'
import { runVercelSchedule } from '@orieljs/vercel'
import { afterEach, describe, expect, test, vi } from 'vitest'

/** A container with an event dispatcher that records the scheduler's events, a console kernel exiting with `code`, and locks that are free unless `taken`. */
function app(options: { code?: number; taken?: boolean } = {}) {
  const container = new Container()
  const seen: string[] = []
  const events = new Dispatcher(container)
  container.instance(EventDispatcher, events)
  events.listen(ScheduledTaskStarting, (e: ScheduledTaskStarting) => void seen.push(`starting ${e.task.getSummaryForDisplay()}`))
  events.listen(ScheduledTaskFinished, (e: ScheduledTaskFinished) => void seen.push(`finished ${e.task.getSummaryForDisplay()} ${typeof e.runtime}`))
  events.listen(ScheduledTaskFailed, (e: ScheduledTaskFailed) => void seen.push(`failed ${e.task.getSummaryForDisplay()}: ${(e.exception as Error).message}`))
  events.listen(ScheduledTaskSkipped, (e: ScheduledTaskSkipped) => void seen.push(`skipped ${e.task.getSummaryForDisplay()}`))
  container.instance(ConsoleKernel, { handle: async () => options.code ?? 0, bootstrap: async () => {} } as unknown as ConsoleKernelContract)
  const lock = (): Lock => ({
    get: (async (callback?: () => unknown) => (options.taken ? false : callback ? callback() : true)) as Lock['get'],
    block: (async () => true) as Lock['block'],
    release: async () => true,
    forceRelease: async () => {},
    owner: () => 'test',
  })
  // The Vercel cron's last run was at 10:00, so the 10:01 minute is due.
  container.instance(CacheManager, { lock, get: async () => '2026-11-25T10:00:00.000Z', forever: async () => true } as unknown as CacheManagerContract)
  return { container, seen }
}

afterEach(() => vi.unstubAllEnvs())

describe('scheduled task events', () => {
  test('a task that runs dispatches Starting then Finished, its runtime in seconds', async () => {
    const { container, seen } = app()
    let runtime = -1
    container.make(EventDispatcher).listen(ScheduledTaskFinished, (e: ScheduledTaskFinished) => void (runtime = e.runtime))
    const event = new ScheduleImpl().call(() => undefined).name('tidy') as ScheduledEventImpl
    await container.run(() => event.run())
    expect(seen).toEqual(['starting tidy', 'finished tidy number'])
    expect(runtime).toBeGreaterThanOrEqual(0)
    expect(Math.round(runtime * 100)).toBe(runtime * 100)
  })

  test('a closure that throws dispatches Failed, not Finished', async () => {
    const { container, seen } = app()
    const event = new ScheduleImpl()
      .call(() => {
        throw new Error('boom')
      })
      .name('explode') as ScheduledEventImpl
    await expect(container.run(() => event.run())).rejects.toThrow('boom')
    expect(seen).toEqual(['starting explode', 'failed explode: boom'])
  })

  test('a command exiting non-zero dispatches Finished then Failed', async () => {
    const { container, seen } = app({ code: 1 })
    const event = new ScheduleImpl().command('reports:send') as ScheduledEventImpl
    await expect(container.run(() => event.run())).rejects.toThrow('"reports:send" exited with code 1.')
    expect(seen).toEqual(['starting reports:send', 'finished reports:send number', 'failed reports:send: "reports:send" exited with code 1.'])
  })

  test('a false when() dispatches Skipped', async () => {
    const { container, seen } = app()
    const event = new ScheduleImpl().call(() => undefined).name('never').when(() => false) as ScheduledEventImpl
    await container.run(() => event.run())
    expect(seen).toEqual(['skipped never'])
  })

  test('withoutOverlapping() or onOneServer() holding it back dispatches nothing', async () => {
    const { container, seen } = app({ taken: true })
    const overlapping = new ScheduleImpl().call(() => undefined).name('busy').withoutOverlapping() as ScheduledEventImpl
    const elsewhere = new ScheduleImpl().call(() => undefined).name('remote').onOneServer() as ScheduledEventImpl
    await container.run(() => overlapping.run())
    await container.run(() => elsewhere.run())
    expect(seen).toEqual([])
  })

  test('the Vercel cron too', async () => {
    const { container, seen } = app()
    const schedule = new ScheduleImpl()
    schedule.call(() => undefined).name('nightly').everyMinute()
    container.instance(Schedule, schedule)
    container.instance(ExceptionHandler, { report: async () => {} } as never)
    vi.stubEnv('CRON_SECRET', 'the-secret')
    const response = await container.run(() => runVercelSchedule('Bearer the-secret', { now: () => new Date('2026-11-25T10:01:30Z') }))
    expect(response.status).toBe(200)
    expect(seen).toEqual(['starting nightly', 'finished nightly number'])
  })
})
