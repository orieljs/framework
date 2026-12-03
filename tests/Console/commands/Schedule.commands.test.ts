import { EventEmitter } from 'node:events'
import type { CacheManager as CacheManagerContract, Lock, MaintenanceMode as MaintenanceModeContract } from '@orieljs/contracts'
import { CacheManager, MaintenanceMode, Schedule } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Kernel,
  QueuedConsoleInput,
  ScheduleClearCacheCommand,
  ScheduledEventImpl,
  ScheduleImpl,
  ScheduleListCommand,
  ScheduleRunCommand,
  ScheduleWorkCommand,
} from '@orieljs/console'
import { describe, expect, test, vi } from 'vitest'

/** An in-memory lock store: a second get() on a name already held returns false, like a real cache lock. */
function fakeCacheManager(held = new Set<string>(), asked: string[] = []): CacheManagerContract {
  return {
    lock: (name: string): Lock => (asked.push(name), {
      get: async () => {
        if (held.has(name)) return false
        held.add(name)
        return true
      },
      block: async () => true,
      release: async () => {
        held.delete(name)
        return true
      },
      forceRelease: async () => {
        held.delete(name)
      },
      owner: () => 'test',
    }),
  } as unknown as CacheManagerContract
}

// withoutOverlapping()/onOneServer() on a closure event with no name() throws, so every event below names itself
// first (schedule.call(...).name('x').withoutOverlapping()).
describe('withoutOverlapping()', () => {
  test('a second concurrent run() is skipped while the first is in-flight', async () => {
    const container = new Container()
    container.instance(CacheManager, fakeCacheManager())
    let concurrent = 0
    let maxConcurrent = 0
    const event = new ScheduleImpl()
      .call(async () => {
        concurrent++
        maxConcurrent = Math.max(maxConcurrent, concurrent)
        await new Promise((resolve) => setTimeout(resolve, 10))
        concurrent--
      })
      .name('overlap-concurrent')
      .withoutOverlapping()
    await container.run(() => Promise.all([event.run(), event.run()]))
    expect(maxConcurrent).toBe(1)
  })

  test('runs normally when CacheManager is not bound', async () => {
    const container = new Container()
    let ran = 0
    const event = new ScheduleImpl()
      .call(() => void ran++)
      .name('overlap-not-bound')
      .withoutOverlapping()
    await container.run(() => event.run())
    expect(ran).toBe(1)
  })
})

describe('onOneServer()', () => {
  test('only one of two "servers" runs it for the same minute', async () => {
    const container = new Container()
    container.instance(CacheManager, fakeCacheManager())
    let ran = 0
    const event = new ScheduleImpl()
      .call(() => void ran++)
      .name('one-server')
      .onOneServer()
    await container.run(() => Promise.all([event.run(), event.run()]))
    expect(ran).toBe(1)
  })

  test('with withoutOverlapping(), the server lock is taken first and a failing one leaves the overlap lock free', async () => {
    const held = new Set<string>()
    const asked: string[] = []
    const store = fakeCacheManager(held, asked)
    const failing = {
      lock: (name: string, seconds?: number): Lock => {
        const lock = store.lock(name, seconds)
        if (!/:\d+$/.test(name)) return lock
        return { ...lock, get: (async () => Promise.reject(new Error('cache down'))) as Lock['get'] }
      },
    } as unknown as CacheManagerContract
    const container = new Container()
    container.instance(CacheManager, failing)
    let ran = 0
    const event = new ScheduleImpl()
      .call(() => void ran++)
      .name('one-server-overlap')
      .withoutOverlapping()
      .onOneServer() as ScheduledEventImpl
    const startedAt = new Date('2024-06-01T14:30:00Z')
    await expect(container.run(() => event.run(startedAt))).rejects.toThrow('cache down')
    expect(ran).toBe(0)
    expect(held.has(event.mutexName())).toBe(false)
    expect(asked[0]).toBe(`${event.mutexName()}:${Math.floor(startedAt.getTime() / 60_000)}`)
  })

  test('with withoutOverlapping(), a lost server lock never takes the overlap lock', async () => {
    const asked: string[] = []
    const container = new Container()
    const event = new ScheduleImpl()
      .call(() => {})
      .name('one-server-lost')
      .withoutOverlapping()
      .onOneServer() as ScheduledEventImpl
    const startedAt = new Date('2024-06-01T14:30:00Z')
    const slot = `${event.mutexName()}:${Math.floor(startedAt.getTime() / 60_000)}`
    container.instance(CacheManager, fakeCacheManager(new Set([slot]), asked))
    await container.run(() => event.run(startedAt))
    expect(asked).toEqual([slot])
  })

  test('runs normally when CacheManager is not bound', async () => {
    const container = new Container()
    let ran = 0
    const event = new ScheduleImpl()
      .call(() => void ran++)
      .name('one-server-not-bound')
      .onOneServer()
    await container.run(() => event.run())
    expect(ran).toBe(1)
  })
})

function setup() {
  const app = new Container()
  const schedule = new ScheduleImpl()
  app.instance(Schedule, schedule)
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  return { app, schedule, output, kernel }
}

describe('ScheduleRunCommand', () => {
  test('prints a message and exits 0 when nothing is due', async () => {
    const { kernel, output } = setup()
    kernel.register(ScheduleRunCommand)
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    expect(output.stdout).toContain('No scheduled commands are ready to run.')
  })

  test('runs every due event and reports a per-event failure without stopping the rest', async () => {
    const { kernel, output, schedule } = setup()
    const ran: string[] = []
    schedule
      .call(() => void ran.push('one'))
      .everyMinute()
      .name('one')
    schedule
      .call(() => {
        throw new Error('boom')
      })
      .everyMinute()
      .name('two')
    schedule
      .call(() => void ran.push('three'))
      .everyMinute()
      .name('three')
    kernel.register(ScheduleRunCommand)
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    expect(ran).toEqual(['one', 'three'])
    expect(output.stderr).toContain('boom')
  })

  test('starts background events without waiting on each, then awaits them all before returning', async () => {
    const { kernel, schedule } = setup()
    const order: string[] = []
    schedule
      .call(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        order.push('background')
      })
      .everyMinute()
      .name('background')
      .runInBackground()
    schedule
      .call(() => void order.push('foreground'))
      .everyMinute()
      .name('foreground')
    kernel.register(ScheduleRunCommand)
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    // The background task was started before the foreground one but only finishes after schedule:run awaits it.
    expect(order).toEqual(['foreground', 'background'])
  })

  test('a background event that throws is reported without stopping the rest', async () => {
    const { kernel, output, schedule } = setup()
    let ranForeground = false
    schedule
      .call(async () => {
        throw new Error('background boom')
      })
      .everyMinute()
      .name('background-failure')
      .runInBackground()
    schedule
      .call(() => void (ranForeground = true))
      .everyMinute()
      .name('foreground-after')
    kernel.register(ScheduleRunCommand)
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    expect(ranForeground).toBe(true)
    expect(output.stderr).toContain('background boom')
  })
})

describe('ScheduleClearCacheCommand', () => {
  test('deletes the lock a stuck withoutOverlapping() event still holds, and names it', async () => {
    const { app, kernel, output, schedule } = setup()
    const held = new Set<string>()
    app.instance(CacheManager, fakeCacheManager(held))
    const stuck = schedule.command('posts:announce').everyMinute().withoutOverlapping(10)
    schedule.command('posts:prune').daily().withoutOverlapping()
    held.add(stuck.mutexName())
    kernel.register(ScheduleClearCacheCommand)
    expect(await kernel.handle(['schedule:clear-cache'])).toBe(0)
    expect(output.stdout).toBe('Deleting mutex for [posts:announce]\n')
    expect(held.size).toBe(0)
  })

  test('says so when no lock is held, and leaves events without withoutOverlapping() alone', async () => {
    const { app, kernel, output, schedule } = setup()
    const asked: string[] = []
    app.instance(CacheManager, fakeCacheManager(new Set(), asked))
    const guarded = schedule.command('posts:prune').withoutOverlapping()
    schedule.command('posts:announce')
    kernel.register(ScheduleClearCacheCommand)
    expect(await kernel.handle(['schedule:clear-cache'])).toBe(0)
    expect(output.stdout).toBe('No mutex files were found.\n')
    expect(asked).toEqual([guarded.mutexName()])
  })

  test('names a closure event by its summary, and works without a cache store at all', async () => {
    const { app, kernel, output, schedule } = setup()
    const held = new Set<string>()
    const digest = schedule.call(() => {}).name('send-digest').withoutOverlapping()
    held.add(digest.mutexName())
    kernel.register(ScheduleClearCacheCommand)
    expect(await kernel.handle(['schedule:clear-cache'])).toBe(0)
    expect(output.stdout).toBe('No mutex files were found.\n')
    app.instance(CacheManager, fakeCacheManager(held))
    expect(await kernel.handle(['schedule:clear-cache'])).toBe(0)
    expect(output.stdout).toContain('Deleting mutex for [send-digest]\n')
  })

  test("has Laravel's description", () => {
    expect(new ScheduleClearCacheCommand().description).toBe('Delete the cached mutex files created by scheduler')
  })
})

describe('ScheduleListCommand', () => {
  test('says so when nothing is scheduled', async () => {
    const { kernel, output } = setup()
    kernel.register(ScheduleListCommand)
    expect(await kernel.handle(['schedule:list'])).toBe(0)
    expect(output.stdout).toContain('No scheduled tasks have been defined.')
  })

  test('lists every event with its summary and cron expression', async () => {
    const { kernel, output, schedule } = setup()
    schedule.command('mail:send').dailyAt('9:0')
    kernel.register(ScheduleListCommand)
    await kernel.handle(['schedule:list'])
    expect(output.stdout).toContain('mail:send')
    expect(output.stdout).toContain('0 9 * * *')
  })
})

describe('ScheduleWorkCommand', () => {
  test('runs due events once per loop and stops when the signal is aborted', async () => {
    const app = new Container()
    const schedule = new ScheduleImpl()
    app.instance(Schedule, schedule)
    const output = new BufferedConsoleOutput()
    const ticks: number[] = []
    schedule.call(() => void ticks.push(Date.now())).everyMinute()

    const controller = new AbortController()
    let sleeps = 0
    const sleep = async (ms: number) => {
      sleeps++
      expect(ms).toBeGreaterThanOrEqual(0)
      expect(ms).toBeLessThanOrEqual(60_000)
      controller.abort()
    }
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(new ScheduleWorkCommand({ sleep, signal: controller.signal }))
    expect(await kernel.handle(['schedule:work'])).toBe(0)
    expect(ticks).toHaveLength(1)
    expect(sleeps).toBe(1)
    expect(output.stdout).toContain('Running scheduled tasks every minute.')
  })

  test('runs once per minute: a wake inside the same minute does not run again', async () => {
    const app = new Container()
    const schedule = new ScheduleImpl()
    app.instance(Schedule, schedule)
    let ran = 0
    schedule.call(() => void ran++).everyMinute()

    const minute = Date.parse('2024-06-01T14:30:00Z')
    // Loop 1 at 14:30:05 runs; loop 2 wakes early at 14:30:59.990 and must not; loop 3 at 14:31:00.010 runs.
    const clock = [minute + 5_000, minute + 59_990, minute + 60_010]
    let tick = 0
    const sleeps: number[] = []
    const controller = new AbortController()
    const sleep = async (ms: number) => {
      sleeps.push(ms)
      tick++
      if (tick === clock.length) controller.abort()
    }
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(new ScheduleWorkCommand({ sleep, signal: controller.signal, now: () => clock[tick]! }))
    expect(await kernel.handle(['schedule:work'])).toBe(0)
    expect(ran).toBe(2)
    expect(sleeps).toEqual([55_010, 20, 59_990 + 10])
  })

  test.each(['SIGTERM', 'SIGINT'])("schedule:work stops on %s and releases its tasks' overlap locks", async (signal) => {
    const app = new Container()
    const held = new Set<string>()
    app.instance(CacheManager, fakeCacheManager(held))
    const schedule = new ScheduleImpl()
    app.instance(Schedule, schedule)
    let started = 0
    let finish!: () => void
    const long = new Promise<void>((resolve) => (finish = resolve))
    schedule
      .call(async () => {
        started++
        await long
      })
      .everyMinute()
      .name('long-task')
      .withoutOverlapping()

    const signals = new EventEmitter()
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(new ScheduleWorkCommand({ signals, sleep: async () => {}, now: () => Date.parse('2024-06-01T14:30:05Z') }))
    const running = kernel.handle(['schedule:work'])
    await vi.waitFor(() => expect(started).toBe(1))
    expect(held.size).toBe(1)

    signals.emit(signal)
    expect(await running).toBe(0)
    expect(held.size).toBe(0)
    finish()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(started).toBe(1)
    expect(signals.listenerCount('SIGTERM') + signals.listenerCount('SIGINT')).toBe(0)
  }, 3000)

  test('after a signal, no further task of that minute starts', async () => {
    const app = new Container()
    const held = new Set<string>()
    app.instance(CacheManager, fakeCacheManager(held))
    const schedule = new ScheduleImpl()
    app.instance(Schedule, schedule)
    const started: string[] = []
    let finish!: () => void
    const long = new Promise<void>((resolve) => (finish = resolve))
    schedule
      .call(async () => {
        started.push('first')
        await long
      })
      .everyMinute()
      .name('first')
      .withoutOverlapping()
    schedule.call(() => void started.push('second')).everyMinute().name('second').withoutOverlapping()

    const signals = new EventEmitter()
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(new ScheduleWorkCommand({ signals, sleep: async () => {}, now: () => Date.parse('2024-06-01T14:30:05Z') }))
    const running = kernel.handle(['schedule:work'])
    await vi.waitFor(() => expect(started).toEqual(['first']))
    signals.emit('SIGTERM')
    expect(await running).toBe(0)
    finish()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(started).toEqual(['first'])
    expect(held.size).toBe(0)
  }, 3000)

  test('onOneServer() events run by schedule:work lock on the minute the loop was due', async () => {
    const app = new Container()
    const schedule = new ScheduleImpl()
    app.instance(Schedule, schedule)
    const lockNames: string[] = []
    app.instance(CacheManager, {
      lock: (name: string): Lock => {
        lockNames.push(name)
        return fakeCacheManager().lock(name, 60)
      },
    } as unknown as CacheManagerContract)
    schedule
      .call(() => {})
      .everyMinute()
      .name('work-one-server')
      .onOneServer()

    const due = Date.parse('2024-06-01T14:30:05Z')
    const controller = new AbortController()
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(
      new ScheduleWorkCommand({ sleep: async () => controller.abort(), signal: controller.signal, now: () => due }),
    )
    await kernel.handle(['schedule:work'])
    expect(lockNames).toHaveLength(1)
    expect(lockNames[0]!.endsWith(`:${Math.floor(due / 60_000)}`)).toBe(true)
  })
})

describe('maintenance mode', () => {
  const maintenance = (active: () => Promise<boolean>): MaintenanceModeContract => ({
    active,
    data: async () => ({ status: 503 }),
    activate: async () => {},
    deactivate: async () => {},
  })

  test('schedule:run skips every task while the app is down, except evenInMaintenanceMode() ones, reading once', async () => {
    const { app, kernel, schedule } = setup()
    let reads = 0
    app.instance(MaintenanceMode, maintenance(async () => (reads++, true)))
    const ran: string[] = []
    schedule.call(() => void ran.push('paused')).everyMinute().name('paused')
    schedule.call(() => void ran.push('kept')).everyMinute().name('kept').evenInMaintenanceMode()
    kernel.register(ScheduleRunCommand)
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    expect([ran, reads]).toEqual([['kept'], 1])
  })

  test('with every task paused, schedule:run says none is ready', async () => {
    const { app, kernel, output, schedule } = setup()
    app.instance(MaintenanceMode, maintenance(async () => true))
    schedule.call(() => {}).everyMinute()
    kernel.register(ScheduleRunCommand)
    await kernel.handle(['schedule:run'])
    expect(output.stdout).toContain('No scheduled commands are ready to run.')
  })

  /** schedule:work for one minute: the first sleep aborts it. */
  const workOneMinute = async (active: () => Promise<boolean>) => {
    const { app, output, schedule } = setup()
    app.instance(MaintenanceMode, maintenance(active))
    const ran: string[] = []
    schedule.call(() => void ran.push('paused')).everyMinute().name('paused')
    schedule.call(() => void ran.push('kept')).everyMinute().name('kept').evenInMaintenanceMode()
    const controller = new AbortController()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(new ScheduleWorkCommand({ sleep: async () => controller.abort(), signal: controller.signal }))
    expect(await kernel.handle(['schedule:work'])).toBe(0)
    return { ran, output }
  }

  test('schedule:work reads maintenance mode once a minute and skips paused tasks', async () => {
    let reads = 0
    const { ran } = await workOneMinute(async () => (reads++, true))
    expect([reads, ran]).toEqual([1, ['kept']])
  })

  // Review Focus 3.
  test('a maintenance read that fails is printed by schedule:work, which runs nothing that minute', async () => {
    const { ran, output } = await workOneMinute(async () => {
      throw new Error('maintenance store down')
    })
    expect(output.stderr).toContain('The scheduled run failed: maintenance store down')
    expect(ran).toEqual([])
  })
})
