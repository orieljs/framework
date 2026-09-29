import { Bus, CallQueuedListener, collect, Queueable, event, Mail, Notification, Queue, Storage } from '@orieljs/framework'
import { FakeFile, RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { PostCreated } from './fixtures/app/app/Events/PostCreated'
import { RecordVisit } from './fixtures/app/app/Jobs/RecordVisit'
import { WelcomeMail } from './fixtures/app/app/Mail/WelcomeMail'
import { Post } from './fixtures/app/app/Models/Post'
import { PostPublished } from './fixtures/app/app/Notifications/PostPublished'
import { IntegrationTest } from './support/IntegrationTest'

/** A job the route never dispatches: faking only it leaves RecordVisit running for real. */
class SomethingElse extends Queueable {
  async handle(): Promise<void> {}
}

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

test('Queue.fake catches a job dispatched from inside a route', async () => {
  const q = Queue.fake()
  await t.get('/after-visit-queued')
  q.assertPushed(RecordVisit)
})

test('Bus.fake catches a queued listener dispatch', async () => {
  const b = Bus.fake()
  await event(new PostCreated(await Post.create({ title: 'x', body: 'y', user_id: 1 })))
  b.assertDispatched(CallQueuedListener)
})

test('Notification.fake catches notify()', async () => {
  const n = Notification.fake()
  const u = await t.user()
  await u.notify(new PostPublished('x'))
  n.assertSentTo(u, PostPublished)
})

test('Notification.send with a Collection notifies each item', async () => {
  const n = Notification.fake()
  const users = collect([await t.user(), await t.user()])
  await Notification.send(users, new PostPublished('x'))
  n.assertSentTimes(PostPublished, 2)
})

test('Mail.fake catches a queued mailable', async () => {
  const m = Mail.fake()
  await Mail.to('a@b.c').queue(new WelcomeMail('A'))
  m.assertQueued(WelcomeMail)
})

test('Storage.fake stores an upload from a real request', async () => {
  const s = Storage.fake('local')
  const response = await t.post('/upload', { avatar: FakeFile.image('a.png') })
  response.assertOk()
  const { path } = response.json<{ path: string }>()
  expect(path).toMatch(/^avatars\//)
  await s.assertExists(path)
})

test('Bus.fake([A]) still runs a non-faked after-response job at terminate', async () => {
  Bus.fake([SomethingElse])
  await t.get('/after-response')
  await t.assertDatabaseCount('visits', 1)
})
