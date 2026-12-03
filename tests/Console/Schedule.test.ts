import { createHash } from 'node:crypto'
import type {
  BusDispatcher as BusDispatcherContract,
  ConsoleKernel as ConsoleKernelContract,
  Job,
  Lock,
  OrielError,
} from '@orieljs/contracts'
import { BusDispatcher, CacheManager, ConfigRepository, ConsoleKernel } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ScheduledEventImpl, ScheduleImpl } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

function event(): ScheduledEventImpl {
  return new ScheduleImpl().call(() => {}) as ScheduledEventImpl
}

function sha1(value: string): string {
  return createHash('sha1').update(value).digest('hex')
}

describe('cron frequency helpers (Laravel-identical expressions)', () => {
  test('everyMinute', () => expect(event().everyMinute().expression).toBe('* * * * *'))
  test('everyFiveMinutes', () => expect(event().everyFiveMinutes().expression).toBe('*/5 * * * *'))
  test('everyFifteenMinutes', () => expect(event().everyFifteenMinutes().expression).toBe('*/15 * * * *'))
  test('everyThirtyMinutes', () => expect(event().everyThirtyMinutes().expression).toBe('*/30 * * * *'))
  test('hourly', () => expect(event().hourly().expression).toBe('0 * * * *'))
  test('hourlyAt', () => expect(event().hourlyAt(15).expression).toBe('15 * * * *'))
  test('daily', () => expect(event().daily().expression).toBe('0 0 * * *'))
  test('dailyAt', () => expect(event().dailyAt('13:30').expression).toBe('30 13 * * *'))
  test('twiceDaily with explicit hours', () => expect(event().twiceDaily(1, 13).expression).toBe('0 1,13 * * *'))
  test('twiceDaily defaults to 1 and 13', () => expect(event().twiceDaily().expression).toBe('0 1,13 * * *'))
  test('weekly', () => expect(event().weekly().expression).toBe('0 0 * * 0'))
  test('weeklyOn', () => expect(event().weeklyOn(2, '8:0').expression).toBe('0 8 * * 2'))
  test('monthly', () => expect(event().monthly().expression).toBe('0 0 1 * *'))
  test('monthlyOn', () => expect(event().monthlyOn(15, '3:0').expression).toBe('0 3 15 * *'))
  test('yearly', () => expect(event().yearly().expression).toBe('0 0 1 1 *'))

  test('weekdays() only touches the day-of-week field', () => {
    expect(event().dailyAt('9:0').weekdays().expression).toBe('0 9 * * 1-5')
  })
  test('weekends() only touches the day-of-week field', () => {
    expect(event().hourly().weekends().expression).toBe('0 * * * 6,0')
  })
  test('cron() sets a raw expression', () => {
    expect(event().cron('*/10 * * * *').expression).toBe('*/10 * * * *')
  })
})

describe('default timezone', () => {
  test('without timezone(), expressions are read in app.timezone', () => {
    const container = new Container()
    container.instance(ConfigRepository, { get: (key: string, fallback?: unknown) => (key === 'app.timezone' ? 'Asia/Kolkata' : fallback) } as never)
    Container.setInstance(container)
    try {
      const e = event().dailyAt('09:00')
      expect(e.isDue(new Date('2024-01-15T03:30:00Z'))).toBe(true)
      expect(e.isDue(new Date('2024-01-15T09:00:00Z'))).toBe(false)
    } finally {
      Container.setInstance(undefined)
    }
  })
})

describe('isDue()', () => {
  test('matches the cron expression at minute precision, in UTC by default', () => {
    const e = event().cron('30 14 1 6 *')
    expect(e.isDue(new Date('2024-06-01T14:30:00Z'))).toBe(true)
    expect(e.isDue(new Date('2024-06-01T14:30:42.123Z'))).toBe(true)
    expect(e.isDue(new Date('2024-06-01T14:31:00Z'))).toBe(false)
    expect(e.isDue(new Date('2024-06-02T14:30:00Z'))).toBe(false)
  })

  test('timezone() is honoured', () => {
    const e = event().cron('0 12 * * *').timezone('America/New_York')
    // 2024-01-15T12:00:00Z is 07:00 in New York (EST, UTC-5, no DST in January).
    expect(e.isDue(new Date('2024-01-15T12:00:00Z'))).toBe(false)
    expect(e.isDue(new Date('2024-01-15T17:00:00Z'))).toBe(true)
  })

  test('between() restricts a time-of-day window (UTC by default, deterministic in CI)', () => {
    const e = event().everyMinute().between('09:00', '17:00')
    expect(e.isDue(new Date('2024-01-15T10:00:00Z'))).toBe(true)
    expect(e.isDue(new Date('2024-01-15T20:00:00Z'))).toBe(false)
  })

  test('between() handles an overnight window that wraps midnight', () => {
    const e = event().everyMinute().between('22:00', '02:00')
    expect(e.isDue(new Date('2024-01-15T23:00:00Z'))).toBe(true)
    expect(e.isDue(new Date('2024-01-15T01:00:00Z'))).toBe(true)
    expect(e.isDue(new Date('2024-01-15T12:00:00Z'))).toBe(false)
  })

  test('isDue() ignores when()/skip() entirely', () => {
    const e = event()
      .everyMinute()
      .when(() => false)
      .skip(() => true)
    expect(e.isDue(new Date())).toBe(true)
  })
})

describe('when()/skip() gate run()', () => {
  test('a false when() prevents the executor from running', async () => {
    let ran = false
    const e = new ScheduleImpl().call(() => {
      ran = true
    }) as ScheduledEventImpl
    e.when(() => false)
    await e.run()
    expect(ran).toBe(false)
  })

  test('a true skip() prevents the executor from running', async () => {
    let ran = false
    const e = new ScheduleImpl().call(() => {
      ran = true
    }) as ScheduledEventImpl
    e.skip(() => true)
    await e.run()
    expect(ran).toBe(false)
  })

  test('when every filter passes, the executor runs', async () => {
    let ran = false
    const e = new ScheduleImpl().call(() => {
      ran = true
    }) as ScheduledEventImpl
    e.when(() => true).skip(() => false)
    await e.run()
    expect(ran).toBe(true)
  })
})

describe('Schedule.command()', () => {
  test('runs through the ConsoleKernel, and defaults description() to the command text', async () => {
    const handled: string[][] = []
    const fakeKernel: ConsoleKernelContract = {
      handle: async (argv) => {
        handled.push(argv)
        return 0
      },
      call: async () => 0,
      output: () => '',
      all: () => ({}),
      register: () => {},
      bootstrap: async () => {},
      command: () => ({}) as never,
    }
    const container = new Container()
    container.instance(ConsoleKernel, fakeKernel)
    const schedule = new ScheduleImpl()
    const e = schedule.command('mail:send', ['--force']) as ScheduledEventImpl
    expect(e.getDescription()).toBe('mail:send')
    await container.run(() => e.run())
    expect(handled).toEqual([['mail:send', '--force']])
  })
})

describe('Schedule.command() failures', () => {
  test('a non-zero exit code rejects run(), so schedule:run reports it', async () => {
    const container = new Container()
    container.instance(ConsoleKernel, {
      handle: async () => 3,
      call: async () => 0,
      output: () => '',
      all: () => ({}),
      register: () => {},
      bootstrap: async () => {},
      command: () => ({}) as never,
    })
    const e = new ScheduleImpl().command('report:send', ['--team=a']) as ScheduledEventImpl
    await expect(container.run(() => e.run())).rejects.toThrow('"report:send --team=a" exited with code 3.')
  })
})

describe('Schedule.job()', () => {
  function fakeBus() {
    const queued: Job[] = []
    const ranNow: Job[] = []
    const bus: BusDispatcherContract = {
      dispatch: async (job) => {
        queued.push(job)
        return undefined
      },
      dispatchSync: async (job) => {
        ranNow.push(job)
        return undefined
      },
      dispatchAfterResponse: () => {},
      chain: () => ({}) as never,
      batch: () => ({}) as never,
      findBatch: async () => undefined,
    }
    const container = new Container()
    container.instance(BusDispatcher, bus)
    return { container, queued, ranNow }
  }

  test('queues a queueable job with the queue/connection overrides, defaulting description() to the class name', async () => {
    const { container, queued, ranNow } = fakeBus()
    // Bus's Queueable base class puts this marker on the prototype.
    class SendEmail implements Job {
      declare queue?: string
      declare connection?: string
      handle() {
        return undefined
      }
    }
    Object.defineProperty(SendEmail.prototype, Symbol.for('oriel:bus.shouldQueue'), { value: true })
    const job = new SendEmail()
    const schedule = new ScheduleImpl()
    const e = schedule.job(job, 'emails', 'redis') as ScheduledEventImpl
    expect(e.getDescription()).toBe('SendEmail')
    await container.run(() => e.run())
    expect(queued).toEqual([job])
    expect(ranNow).toEqual([])
    expect(job.queue).toBe('emails')
    expect(job.connection).toBe('redis')
  })

  test('runs a job that is not queueable right away, ignoring the queue argument (Laravel: dispatchNow)', async () => {
    const { container, queued, ranNow } = fakeBus()
    class Prune implements Job {
      declare queue?: string
      handle() {
        return undefined
      }
    }
    const job = new Prune()
    await container.run(() => new ScheduleImpl().job(job, 'emails').run())
    expect(ranNow).toEqual([job])
    expect(queued).toEqual([])
    expect(job.queue).toBeUndefined()
  })
})

describe('Schedule.call()/events()/dueEvents()', () => {
  test('call() runs the given callback', async () => {
    let ran = false
    const schedule = new ScheduleImpl()
    schedule.call(() => {
      ran = true
    })
    await schedule.events()[0]!.run()
    expect(ran).toBe(true)
  })

  test('events() lists every scheduled event; dueEvents() filters by isDue(now)', () => {
    const schedule = new ScheduleImpl()
    const rare = schedule.call(() => {}).cron('0 0 1 1 *') // only Jan 1st, midnight
    const always = schedule.call(() => {}).everyMinute()
    expect(schedule.events()).toHaveLength(2)
    const due = schedule.dueEvents(new Date('2024-06-15T10:00:00Z'))
    expect(due).toEqual([always])
    expect(due).not.toContain(rare)
  })
})

describe('mutex keys (same as Laravel)', () => {
  function fakeCache() {
    const lockNames: string[] = []
    const cache = {
      lock: (name: string, _seconds?: number) => {
        lockNames.push(name)
        const lock: Lock = {
          get: (async (callback?: () => unknown) => (callback ? callback() : true)) as Lock['get'],
          block: (async () => true) as Lock['block'],
          release: async () => true,
          forceRelease: async () => {},
          owner: () => 'test',
        }
        return lock
      },
    } as unknown as import('@orieljs/contracts').CacheManager
    const container = new Container()
    container.instance(CacheManager, cache)
    return { container, lockNames }
  }

  test('a command event keys its mutex on sha1(expression + full command string incl. parameters)', async () => {
    const { container, lockNames } = fakeCache()
    container.instance(ConsoleKernel, {
      handle: async () => 0,
      call: async () => 0,
      output: () => '',
      all: () => ({}),
      register: () => {},
      bootstrap: async () => {},
      command: () => ({}) as never,
    })
    const schedule = new ScheduleImpl()
    const e = schedule.command('mail:send', ['--force', 'now']) as ScheduledEventImpl
    e.everyFiveMinutes().withoutOverlapping()
    await container.run(() => e.run())
    const expectedKey = sha1('*/5 * * * *' + 'mail:send --force now')
    expect(lockNames.some((name) => name.includes(expectedKey))).toBe(true)
  })

  test('onOneServer() keys its lock on the minute run() was started for, not the current clock', async () => {
    const { container, lockNames } = fakeCache()
    const e = new ScheduleImpl()
      .call(() => {})
      .name('one-server-minute')
      .onOneServer() as ScheduledEventImpl
    const startedAt = new Date('2024-06-01T14:30:59Z')
    await container.run(() => e.run(startedAt))
    const minute = Math.floor(startedAt.getTime() / 60_000)
    expect(lockNames).toEqual([`framework/schedule-${sha1('one-server-minute')}:${minute}`])
  })

  test('a closure event with name() set keys its mutex on sha1(name())', async () => {
    const { container, lockNames } = fakeCache()
    const e = new ScheduleImpl().call(() => {}) as ScheduledEventImpl
    e.name('send-report').withoutOverlapping()
    await container.run(() => e.run())
    const expectedKey = sha1('send-report')
    expect(lockNames.some((name) => name.includes(expectedKey))).toBe(true)
  })

  test("withoutOverlapping() on an unnamed closure event throws Laravel's message as an OrielError (kind Server, status 500)", () => {
    const e = new ScheduleImpl().call(() => {}) as ScheduledEventImpl
    let caught: unknown
    try {
      e.withoutOverlapping()
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
    const err = caught as OrielError
    expect(err.kind).toBe('Server')
    expect(err.status).toBe(500)
    expect(err.message).toBe(
      "A scheduled event name is required to prevent overlapping. Use the 'name' method before 'withoutOverlapping'.",
    )
  })

  test('onOneServer() on an unnamed closure event throws the onOneServer variant of the message', () => {
    const e = new ScheduleImpl().call(() => {}) as ScheduledEventImpl
    let caught: unknown
    try {
      e.onOneServer()
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
    const err = caught as OrielError
    expect(err.kind).toBe('Server')
    expect(err.status).toBe(500)
    expect(err.message).toBe(
      "A scheduled event name is required to prevent overlapping. Use the 'name' method before 'onOneServer'.",
    )
  })

  test('withoutOverlapping()/onOneServer() do not throw once name() has been called first', () => {
    const e = new ScheduleImpl().call(() => {}) as ScheduledEventImpl
    expect(() => e.name('send-report').withoutOverlapping().onOneServer()).not.toThrow()
  })

  test('withoutOverlapping()/onOneServer() do not throw on a command event, which never needs name()', () => {
    const e = new ScheduleImpl().command('mail:send') as ScheduledEventImpl
    expect(() => e.withoutOverlapping().onOneServer()).not.toThrow()
  })

  test('job() names the event after the job class, so withoutOverlapping() does not throw', async () => {
    const { container } = fakeCache()
    container.instance(BusDispatcher, {
      dispatch: async () => undefined,
      dispatchSync: async () => undefined,
      dispatchAfterResponse: () => {},
      chain: () => ({}) as never,
      batch: () => ({}) as never,
      findBatch: async () => undefined,
    })
    class Prune implements Job {
      handle() {
        return undefined
      }
    }
    const e = new ScheduleImpl().job(new Prune()) as ScheduledEventImpl
    expect(() => e.withoutOverlapping()).not.toThrow()
    expect(e.getName()).toBe('Prune')
    await container.run(() => e.run())
  })
})

test('a due task is not due while the app is down, unless it runs evenInMaintenanceMode()', () => {
  const noon = new Date(Date.UTC(2026, 11, 1, 12, 0))
  const schedule = new ScheduleImpl()
  const paused = schedule.call(() => {}).everyMinute()
  const kept = schedule.call(() => {}).everyMinute().evenInMaintenanceMode()
  expect([paused.isDue(noon), paused.isDue(noon, true), kept.isDue(noon, true)]).toEqual([true, false, true])
  expect([paused.runsInMaintenanceMode(), kept.runsInMaintenanceMode()]).toEqual([false, true])
  expect([schedule.dueEvents(noon, true), schedule.dueEvents(noon)]).toEqual([[kept], [paused, kept]])
})
