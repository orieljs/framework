import { QueueManager, type Application, type Job, type Queue, type QueuePayload } from '@orieljs/contracts'
import { QueueFake } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class ProcessPodcast implements Job {
  constructor(readonly podcastId = 1) {}
  handle() {}
}
class Transcode implements Job {
  handle() {}
}

/** A stand-in for Queue's manager: remembers what reached it. */
class RealQueue implements QueueManager {
  readonly pushed: Array<[string | undefined, Job]> = []
  connection(name?: string): Queue {
    return { ...this, push: async (job: Job) => { this.pushed.push([name, job]); return 'real' } } as unknown as Queue
  }
  async push(job: Job) { this.pushed.push([undefined, job]); return 'real' }
  async later(_delay: number, job: Job) { return this.push(job) }
  async pushRaw() { return 'raw' }
  async pop() { return undefined }
  async size() { return 0 }
  async clear() { return 0 }
  extend() {}
  before() {}
  after() {}
  failing() {}
}

class QueueTest extends KernelTest {
  real = new RealQueue()
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.real = new RealQueue()
    app.instance(QueueManager, this.real)
  }
}

const t = QueueTest.boot()
const queue = () => t.app.make(QueueManager)

describe('QueueFake', () => {
  test('records push/later on any connection, with queue, connection and delay', async () => {
    const fake = QueueFake.fake()
    await queue().push(new ProcessPodcast(3), 'audio')
    await queue().connection('redis').later(60, new Transcode(), 'video')
    expect(t.real.pushed).toEqual([])
    fake.assertPushed(ProcessPodcast)
    fake.assertPushed(ProcessPodcast, (job) => job.podcastId === 3)
    fake.assertPushed(ProcessPodcast, 1)
    fake.assertPushedOn('audio', ProcessPodcast)
    fake.assertPushed(Transcode, (_job, queueName, connection) => queueName === 'video' && connection === 'redis')
    fake.assertNotPushed(ProcessPodcast, (job) => job.podcastId === 4)
    fake.assertCount(2)
    expect(fake.jobs[1]).toMatchObject({ delay: 60, connection: 'redis', queue: 'video', raw: false })
    expect(await queue().size('audio')).toBe(1)
    expect(fake.hasPushed(Transcode)).toBe(true)
    expect(() => fake.assertPushedOn('video', ProcessPodcast)).toThrow('The expected [ProcessPodcast] job was not pushed.')
    expect(() => fake.assertPushedTimes(Transcode, 2)).toThrow('pushed 1 times instead of 2 times')
    expect(() => fake.assertNotPushed(Transcode)).toThrow('The unexpected [Transcode] job was pushed.')
    expect(() => fake.assertNothingPushed()).toThrow('The following jobs were pushed unexpectedly:\n\n- ProcessPodcast\n- Transcode')
    expect(() => fake.assertCount(3)).toThrow('Expected 3 jobs to be pushed, but found 2 instead.')
    expect(await queue().clear('audio')).toBe(1)
    fake.assertCount(1)
  })

  test('size() and clear() through connection(name) only see that connection\'s jobs', async () => {
    const fake = QueueFake.fake()
    await queue().push(new ProcessPodcast(1), 'audio')
    await queue().connection('redis').push(new ProcessPodcast(2), 'audio')
    await queue().connection('redis').push(new Transcode(), 'video')
    await queue().connection('sqs').push(new Transcode(), 'video')
    expect(await queue().size()).toBe(4)
    expect(await queue().size('audio')).toBe(2)
    expect(await queue().connection('redis').size()).toBe(2)
    expect(await queue().connection('redis').size('audio')).toBe(1)
    expect(await queue().connection('sqs').size('audio')).toBe(0)
    expect(await queue().connection().size()).toBe(1)
    expect(await queue().connection('redis').clear('video')).toBe(1)
    expect(await queue().connection('redis').clear()).toBe(1)
    fake.assertCount(2)
    expect(fake.jobs.map((pushed) => pushed.connection)).toEqual([undefined, 'sqs'])
    expect(await queue().clear()).toBe(2)
    fake.assertNothingPushed()
  })

  test('raw payloads match by registry or display name', async () => {
    const fake = QueueFake.fake()
    const payload = { uuid: 'u1', job: 'Mail.SendQueuedMailable', displayName: 'SendQueuedMailable', data: {}, attempts: 0, pushedAt: 0 } satisfies QueuePayload
    expect(await queue().pushRaw(payload, 'mail')).toBe('u1')
    fake.assertPushed('Mail.SendQueuedMailable')
    fake.assertPushed('SendQueuedMailable')
    fake.assertPushedOn('mail', 'SendQueuedMailable')
  })

  test('chains stored by Bus under the protocol key', async () => {
    const fake = QueueFake.fake()
    const first = Object.assign(new ProcessPodcast(1), { [Symbol.for('oriel:queue.chain')]: { jobs: [new Transcode()] } })
    await queue().push(first)
    await queue().push(new ProcessPodcast(2))
    fake.assertPushedWithChain(ProcessPodcast, [Transcode])
    fake.assertPushedWithoutChain(ProcessPodcast, (job) => job.podcastId === 2)
    expect(() => fake.assertPushedWithChain(ProcessPodcast, [Transcode, Transcode])).toThrow('The expected chain was not pushed with [ProcessPodcast].')
  })

  test('with a list, other jobs reach the real queue on the same connection', async () => {
    const fake = QueueFake.fake(ProcessPodcast)
    await queue().push(new ProcessPodcast())
    await queue().connection('redis').push(new Transcode())
    expect(t.real.pushed).toEqual([['redis', new Transcode()]])
    fake.assertPushed(ProcessPodcast)
    fake.assertNotPushed(Transcode)
    const except = QueueFake.fakeExcept(ProcessPodcast)
    expect(except.manager).toBe(t.real)
  })

  test('pop() never hands a faked job to a worker; extend() is a no-op', async () => {
    const fake = QueueFake.fake()
    await queue().push(new ProcessPodcast())
    expect(await queue().pop()).toBeUndefined()
    fake.extend('x', () => t.real)
    fake.assertCount(1)
  })
})
