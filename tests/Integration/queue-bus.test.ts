import { Mail, Notification, event } from '@orieljs/framework'
import { ConfigRepository, MailManager, QueueManager, type Application as AppContract } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { describe, expect, test } from 'vitest'
import { PostCreated } from './fixtures/app/app/Events/PostCreated'
import { WelcomeMail } from './fixtures/app/app/Mail/WelcomeMail'
import { Post } from './fixtures/app/app/Models/Post'
import { PostPublished } from './fixtures/app/app/Notifications/PostPublished'
import { IntegrationTest } from './support/IntegrationTest'

/** The fixture app with the queue connection under test and the array mailer. */
function queueTest(connection: 'database' | 'sync' | 'redis') {
  return class extends IntegrationTest {
    protected override async defineEnvironment(app: AppContract): Promise<void> {
      await super.defineEnvironment(app)
      const config = app.make(ConfigRepository)
      config.set('queue.default', connection)
      config.set('mail.default', 'array')
      if (connection === 'redis') config.set('database.redis.default.url', process.env.REDIS_URL)
    }

    override async tearDown(): Promise<void> {
      // db 11 is ours alone: leave nothing behind for the next test.
      if (connection === 'redis') await this.app.make(QueueManager).connection('redis').clear('default')
      await super.tearDown()
    }
  }
}

const sentMailOf = (t: IntegrationTest) => (t.app.make(MailManager).mailer('array') as unknown as { transport: { sent: unknown[] } }).transport.sent

const post = () => Post.create({ title: 'Hello', body: 'World', user_id: 1 })

describe('on the database queue', () => {
  const t = queueTest('database').boot({ uses: [RefreshDatabase] })
  const sentMail = () => sentMailOf(t)

  test('a queued mailable is stored as a job and sent by the worker', async () => {
    await Mail.to('ann@example.com').queue(new WelcomeMail('Ann'))
    await t.assertDatabaseCount('jobs', 1)
    expect(sentMail()).toHaveLength(0)
    await t.artisan('queue:work', { '--stop-when-empty': true }).assertExitCode(0)
    await t.assertDatabaseCount('jobs', 0)
    expect(sentMail()).toHaveLength(1)
  })

  test('a queued notification sends mail and writes a database notification, one job per channel', async () => {
    const user = await t.user()
    await user.notify(new PostPublished('Hello'))
    await t.assertDatabaseCount('jobs', 2)
    await t.assertDatabaseCount('notifications', 0)
    await t.artisan('queue:work', { '--stop-when-empty': true }).assertExitCode(0)
    await t.assertDatabaseCount('jobs', 0)
    await t.assertDatabaseHas('notifications', { notifiable_id: user.getKey() })
    expect(sentMail()).toHaveLength(1)
  })

  test('an on-demand queued notification skips the database channel', async () => {
    await Notification.route('mail', 'bo@example.com').notify(new PostPublished('Hi'))
    await t.assertDatabaseCount('jobs', 2) // one per channel, as for a notifiable; the database job is skipped by the worker
    await t.artisan('queue:work', { '--stop-when-empty': true }).assertExitCode(0)
    await t.assertDatabaseCount('jobs', 0)
    await t.assertDatabaseCount('failed_jobs', 0)
    await t.assertDatabaseCount('notifications', 0)
    expect(sentMail()).toHaveLength(1)
  })

  test('a queued event listener runs on the worker through CallQueuedListener', async () => {
    await event(new PostCreated(await post()))
    await t.assertDatabaseCount('jobs', 1)
    expect(sentMail()).toHaveLength(0)
    await t.artisan('queue:work', { '--stop-when-empty': true }).assertExitCode(0)
    await t.assertDatabaseCount('jobs', 0)
    expect(sentMail()).toHaveLength(1)
  })
})

describe('on the sync queue', () => {
  const t = queueTest('sync').boot({ uses: [RefreshDatabase] })

  test('a sync queued mailable is sent at once', async () => {
    await Mail.to('ann@example.com').queue(new WelcomeMail('Ann'))
    expect(sentMailOf(t)).toHaveLength(1)
    await t.assertDatabaseCount('jobs', 0)
  })
})

describe.skipIf(!process.env.REDIS_URL)('on the redis queue', () => {
  const t = queueTest('redis').boot({ uses: [RefreshDatabase] })

  test('a queued mailable round-trips through redis', async () => {
    const connection = t.app.make(QueueManager).connection('redis')
    await Mail.to('ann@example.com').queue(new WelcomeMail('Ann'))
    await t.assertDatabaseCount('jobs', 0)
    expect(await connection.size('default')).toBe(1)
    expect(sentMailOf(t)).toHaveLength(0)
    await t.artisan('queue:work', { connection: 'redis', '--stop-when-empty': true }).assertExitCode(0)
    expect(await connection.size('default')).toBe(0)
    expect(sentMailOf(t)).toHaveLength(1)
  })
})
