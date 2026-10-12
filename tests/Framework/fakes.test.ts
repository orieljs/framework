import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Bus, Event, Mail, Notification, Queue, Storage } from '@orieljs/framework'
import { BusFake, EventFake, FakeDisk, MailFake, NotificationFake, QueueFake } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

let dir: string
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-fakes-'))
  process.env.APP_KEY ??= 'base64:' + Buffer.alloc(32, 1).toString('base64')
  await (await Application.configure({ basePath: dir }).create()).boot()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('each facade has a fake extra that installs the Testing fake', () => {
  expect(Mail.fake()).toBeInstanceOf(MailFake)
  expect(Queue.fake()).toBeInstanceOf(QueueFake)
  expect(Bus.fake()).toBeInstanceOf(BusFake)
  expect(Event.fake()).toBeInstanceOf(EventFake)
  expect(Storage.fake('local')).toBeInstanceOf(FakeDisk)
  expect(Notification.fake()).toBeInstanceOf(NotificationFake)
})

test('the facade root is the installed fake and swap stays available', () => {
  const fake = Mail.fake()
  expect(Mail.getFacadeRoot()).toBe(fake)
  expect(typeof Mail.swap).toBe('function')
})

test('existing facade statics keep working', () => {
  expect(typeof Storage.disk).toBe('function')
  expect(typeof Notification.send).toBe('function')
})

test('the testing subpath hides internal helpers', async () => {
  const testing = await import('@orieljs/framework/testing')
  for (const name of ['SHOULD_QUEUE', 'isQueueable', 'parseSetCookie']) expect(testing).not.toHaveProperty(name)
  expect(testing).toHaveProperty('TestCase')
  expect(testing).toHaveProperty('RefreshDatabase')
})

test('Live.test() is on the testing subpath and the main entry alike', async () => {
  const testing = await import('@orieljs/framework/testing')
  const framework = await import('@orieljs/framework')
  expect(testing.Live).toBe(framework.Live)
  expect(testing.Testable).toBe(framework.Testable)
  expect(typeof testing.Live.test).toBe('function')
})

test('the testing subpath exports the time travel helpers', async () => {
  const testing = await import('@orieljs/framework/testing')
  for (const name of ['travelTo', 'travel', 'travelBack', 'freezeTime', 'freezeSecond', 'InteractsWithTime', 'Wormhole']) {
    expect(testing).toHaveProperty(name)
  }
})
