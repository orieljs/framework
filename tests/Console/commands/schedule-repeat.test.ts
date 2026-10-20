import type { CacheManager as CacheManagerContract, Lock } from '@orieljs/contracts'
import { CacheManager, Schedule } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Kernel,
  QueuedConsoleInput,
  ScheduleImpl,
  ScheduleInterruptCommand,
  ScheduleRunCommand,
  ScheduleWorkCommand,
} from '@orieljs/console'
import { describe, expect, test } from 'vitest'

/** A clock the commands read and a sleep that moves it on, so a minute passes at once. */
function fakeClock(start: number) {
  const clock = { time: start }
  return {
    clock,
    now: () => clock.time,
    sleep: async (ms: number) => {
      clock.time += ms
    },
  }
}

/** Locks and keys in memory: a second get() of a held lock fails, as a real cache lock does. */
function fakeCache(values = new Map<string, unknown>(), held = new Set<string>()) {
  return {
    values,
    lock: (name: string): Lock => ({
      get: async () => (held.has(name) ? false : (held.add(name), true)),
      block: async () => true,
      release: async () => held.delete(name),
      forceRelease: async () => void held.delete(name),
      owner: () => 'test',
    }),
    get: async (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
    put: async (key: string, value: unknown) => (values.set(key, value), true),
    forget: async (key: string) => values.delete(key),
  } as unknown as CacheManagerContract & { values: Map<string, unknown> }
}

function setup() {
  const app = new Container()
  const schedule = new ScheduleImpl()
  app.instance(Schedule, schedule)
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  return { app, schedule, output, kernel }
}

const MINUTE = Date.UTC(2026, 0, 5, 10, 0, 0)

describe('schedule:run keeps running the every-N-seconds events until the minute ends', () => {
  test('everyTenSeconds runs six times in its minute; an everyMinute event once', async () => {
    const { kernel, schedule } = setup()
    const { now, sleep } = fakeClock(MINUTE)
    const ticks: number[] = []
    let minutely = 0
    schedule.call(() => void ticks.push((now() - MINUTE) / 1000)).everyTenSeconds().name('tick')
    schedule.call(() => void minutely++).everyMinute().name('minutely')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    expect(await kernel.handle(['schedule:run'])).toBe(0)
    expect(ticks).toEqual([0, 10, 20, 30, 40, 50])
    expect(minutely).toBe(1)
    expect(now()).toBeGreaterThanOrEqual(MINUTE + 60_000)
  })

  test('a minute with no repeating event returns at once', async () => {
    const { kernel, schedule } = setup()
    const { now, sleep } = fakeClock(MINUTE)
    schedule.call(() => {}).everyMinute().name('minutely')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(now()).toBe(MINUTE)
  })

  test('onOneServer: the server that won the minute keeps it for every repetition', async () => {
    const { app, kernel, schedule } = setup()
    app.instance(CacheManager, fakeCache())
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    schedule.call(() => void runs++).everyFifteenSeconds().name('one-server-repeat').onOneServer()
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(runs).toBe(4)
  })

  test('a failing repetition is reported, and the others still run', async () => {
    const { kernel, output, schedule } = setup()
    const { now, sleep } = fakeClock(MINUTE)
    let calls = 0
    schedule
      .call(() => {
        if (++calls === 2) throw new Error('second boom')
      })
      .everyThirtySeconds()
      .name('flaky')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(calls).toBe(2)
    expect(output.stderr).toContain('second boom')
  })
})

describe('schedule:interrupt', () => {
  test('stops the repetitions of the running schedule:run, and lasts until the minute ends', async () => {
    const { app, kernel, schedule, output } = setup()
    const cache = fakeCache()
    app.instance(CacheManager, cache)
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    schedule
      .call(async () => {
        if (++runs === 2) {
          const interrupt = new ScheduleInterruptCommand({ now })
          kernel.register(interrupt)
          await kernel.call('schedule:interrupt')
        }
      })
      .everyTenSeconds()
      .name('interruptible')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(runs).toBe(2)
    expect(cache.values.get('oriel:schedule:interrupt')).toBe(true)
    expect(kernel.output()).toContain('Broadcasting schedule interrupt signal.')
    void output
  })

  test('a new schedule:run clears an old interrupt before it repeats', async () => {
    const { app, kernel, schedule } = setup()
    const cache = fakeCache(new Map([['oriel:schedule:interrupt', true]]))
    app.instance(CacheManager, cache)
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    schedule.call(() => void runs++).everyThirtySeconds().name('cleared')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(runs).toBe(2)
  })

  test('needs a cache', async () => {
    const { kernel, output } = setup()
    kernel.register(new ScheduleInterruptCommand())
    expect(await kernel.handle(['schedule:interrupt'])).toBe(1)
    expect(output.stderr).toContain('cache')
  })
})

test('schedule:work repeats the every-N-seconds events within each minute too', async () => {
  const { kernel, schedule } = setup()
  const { clock, now } = fakeClock(MINUTE)
  const controller = new AbortController()
  const ticks: number[] = []
  schedule.call(() => void ticks.push((now() - MINUTE) / 1000)).everyTwentySeconds().name('work-tick')
  const sleep = async (ms: number) => {
    clock.time += ms
    if (clock.time >= MINUTE + 60_000) controller.abort()
  }
  kernel.register(new ScheduleWorkCommand({ now, sleep, signal: controller.signal }))
  await kernel.handle(['schedule:work'])
  expect(ticks).toEqual([0, 20, 40])
})

describe('each repetition counts from when its event ran', () => {
  test('an event after a slow one in the first pass repeats N seconds after its own run', async () => {
    const { kernel, schedule } = setup()
    const { clock, now, sleep } = fakeClock(MINUTE)
    const ticks: number[] = []
    schedule.call(() => void (clock.time += 15_000)).everyMinute().name('slow')
    schedule.call(() => void ticks.push((now() - MINUTE) / 1000)).everyTenSeconds().name('after-slow')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(ticks).toEqual([15, 25, 35, 45, 55])
  })

  test('a long background event in the first pass does not hold the repetitions back, and is awaited at the end', async () => {
    const { kernel, schedule } = setup()
    const { clock, now, sleep } = fakeClock(MINUTE)
    const ticks: number[] = []
    let backgroundDone = false
    schedule
      .call(async () => {
        // A real timer fires only after the fake-clock repetitions (all microtasks) are done; then five minutes pass.
        await new Promise((resolve) => setTimeout(resolve, 20))
        clock.time += 5 * 60_000
        backgroundDone = true
      })
      .everyMinute()
      .runInBackground()
      .name('long-backup')
    schedule.call(() => void ticks.push((now() - MINUTE) / 1000)).everyTenSeconds().name('beside-backup')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(ticks).toEqual([0, 10, 20, 30, 40, 50])
    expect(backgroundDone).toBe(true)
  })
})

describe('the interrupt signal', () => {
  test('one sent while the first pass runs stops the repetitions', async () => {
    const { app, kernel, schedule } = setup()
    app.instance(CacheManager, fakeCache())
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    schedule.call(() => void runs++).everyTenSeconds().name('early-interrupted')
    schedule
      .call(async () => {
        kernel.register(new ScheduleInterruptCommand({ now }))
        await kernel.call('schedule:interrupt')
      })
      .everyMinute()
      .name('deploy')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    await kernel.handle(['schedule:run'])
    expect(runs).toBe(1)
  })

  test('a cache that fails to read is reported once the background runs settle, not read as no interrupt', async () => {
    const { app, kernel, output, schedule } = setup()
    const failing = { ...fakeCache(), get: async () => Promise.reject(new Error('cache is down')) }
    app.instance(CacheManager, failing as unknown as CacheManagerContract)
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    let backgroundDone = false
    schedule
      .call(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        backgroundDone = true
      })
      .everyMinute()
      .runInBackground()
      .name('background-beside-failing-cache')
    schedule.call(() => void runs++).everyTenSeconds().name('failing-cache')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    expect(await kernel.handle(['schedule:run'])).toBe(1)
    expect(output.stderr).toContain('cache is down')
    expect(runs).toBe(1)
    expect(backgroundDone).toBe(true)
  })

  test('a cache that fails to clear the signal stops schedule:run before anything runs', async () => {
    const { app, kernel, output, schedule } = setup()
    const failing = { ...fakeCache(), forget: async () => Promise.reject(new Error('cannot forget')) }
    app.instance(CacheManager, failing as unknown as CacheManagerContract)
    const { now, sleep } = fakeClock(MINUTE)
    let runs = 0
    schedule.call(() => void runs++).everyTenSeconds().name('never-cleared')
    kernel.register(new ScheduleRunCommand({ now, sleep }))
    expect(await kernel.handle(['schedule:run'])).toBe(1)
    expect(output.stderr).toContain('cannot forget')
    expect(runs).toBe(0)
  })

  test('schedule:work reports a failing cache and keeps working the next minute', async () => {
    const { app, kernel, output, schedule } = setup()
    const failing = { ...fakeCache(), get: async () => Promise.reject(new Error('cache is down')) }
    app.instance(CacheManager, failing as unknown as CacheManagerContract)
    const { clock, now } = fakeClock(MINUTE)
    const controller = new AbortController()
    const ticks: number[] = []
    schedule.call(() => void ticks.push((now() - MINUTE) / 1000)).everyThirtySeconds().name('work-failing-cache')
    const sleep = async (ms: number) => {
      clock.time += ms
      if (clock.time >= MINUTE + 120_000) controller.abort()
    }
    kernel.register(new ScheduleWorkCommand({ now, sleep, signal: controller.signal }))
    expect(await kernel.handle(['schedule:work'])).toBe(0)
    expect(ticks.map(Math.floor)).toEqual([0, 60])
    expect(output.stderr).toContain('cache is down')
  })
})
