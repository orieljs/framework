import { createHash } from 'node:crypto'
import type { Job, ScheduledEvent } from '@orieljs/contracts'
import { ScheduleImpl } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex')

class PruneReports implements Job {
  handle() {
    return undefined
  }
}

/** Read through the contract, as an app's test reads Schedule.events(). */
const events = (schedule: ScheduleImpl): ScheduledEvent[] => schedule.events()

describe('what a scheduled event runs', () => {
  test('command is the console command with its parameters, for Schedule.command() events only', () => {
    const schedule = new ScheduleImpl()
    schedule.command('posts:announce', ['--force'])
    schedule.call(() => {})
    schedule.job(new PruneReports())
    expect(events(schedule).map((event) => event.command)).toEqual(['posts:announce --force', undefined, undefined])
  })

  test('getSummaryForDisplay() is the name, else the description: the command, the job class or "Closure"', () => {
    const schedule = new ScheduleImpl()
    schedule.command('posts:announce', ['--force'])
    schedule.job(new PruneReports())
    schedule.call(() => {})
    schedule.call(() => {}).name('send-digest')
    expect(events(schedule).map((event) => event.getSummaryForDisplay())).toEqual(['posts:announce', 'PruneReports', 'Closure', 'send-digest'])
  })
})

describe('withoutOverlapping() details', () => {
  test('preventsOverlapping says whether withoutOverlapping() was called; expiresAt is its lock lifetime in minutes', () => {
    const schedule = new ScheduleImpl()
    const plain = schedule.command('posts:announce')
    const guarded = schedule.command('posts:prune').withoutOverlapping(10)
    const defaulted = schedule.command('posts:index').withoutOverlapping()
    expect([plain.preventsOverlapping, guarded.preventsOverlapping, defaulted.preventsOverlapping]).toEqual([false, true, true])
    expect([plain.expiresAt, guarded.expiresAt, defaulted.expiresAt]).toEqual([1440, 10, 1440])
  })

  test("mutexName() is Laravel's: framework/schedule- and the sha1 of the expression and the command", () => {
    const event = new ScheduleImpl().command('posts:announce').everyMinute().withoutOverlapping(10)
    expect(event.mutexName()).toBe(`framework/schedule-${sha1('* * * * *posts:announce')}`)
  })

  test('for a closure or a job it is the sha1 of the name, and of nothing for an unnamed closure (no throw)', () => {
    const schedule = new ScheduleImpl()
    expect(schedule.call(() => {}).name('send-digest').mutexName()).toBe(`framework/schedule-${sha1('send-digest')}`)
    expect(schedule.job(new PruneReports()).mutexName()).toBe(`framework/schedule-${sha1('PruneReports')}`)
    expect(schedule.call(() => {}).mutexName()).toBe(`framework/schedule-${sha1('')}`)
  })
})
