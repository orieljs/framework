import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Event, Mail, Mailable, MessageSending, MessageSent } from '@orieljs/framework'
import { ConfigRepository, MailManager, type Content, type Envelope, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

class Welcome extends Mailable {
  override async envelope(): Promise<Envelope> {
    return { subject: 'Welcome', to: ['ann@example.com'] }
  }
  override async content(): Promise<Content> {
    return { htmlString: '<p>Hi</p>' }
  }
}

class QueuedWelcome extends Welcome implements ShouldQueue {
  readonly shouldQueue = true
}

/** The framework's application in a temporary folder, with the array mailer and the sync queue. */
class MailEventsTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-mail-events-'))
    return Application.configure({ basePath: this.#dir }).create()
  }

  protected override defineEnvironment(app: AppContract): void {
    app.make(ConfigRepository).set('mail.default', 'array')
    app.make(ConfigRepository).set('queue.default', 'sync')
  }

  override async tearDown(): Promise<void> {
    await super.tearDown()
    rmSync(this.#dir, { recursive: true, force: true })
  }

  sent(): unknown[] {
    return (this.app.make(MailManager).mailer('array') as unknown as { transport: { sent: unknown[] } }).transport.sent
  }
}

const t = MailEventsTest.boot()

const record = () => {
  const seen: string[] = []
  Event.listen(MessageSending, (event: MessageSending) => void seen.push(`sending ${event.message.subject} ${event.data.mailable.constructor.name}`))
  Event.listen(MessageSent, (event: MessageSent) => void seen.push(`sent ${event.message.subject} ${typeof event.sent.messageId} ${event.data.mailable.constructor.name}`))
  return seen
}

test('sending mail dispatches MessageSending then MessageSent', async () => {
  const seen = record()
  await Mail.send(new Welcome())
  expect(seen).toEqual(['sending Welcome Welcome', 'sent Welcome string Welcome'])
  await Mail.to('bo@example.com').send(new QueuedWelcome())
  expect(seen.slice(2)).toEqual(['sending Welcome QueuedWelcome', 'sent Welcome string QueuedWelcome'])
  expect(t.sent()).toHaveLength(2)
})

test('a false from a MessageSending listener stops it', async () => {
  const seen = record()
  Event.listen(MessageSending, () => false)
  expect(await Mail.sendNow(new Welcome())).toBeUndefined()
  expect(t.sent()).toHaveLength(0)
  expect(seen).toEqual(['sending Welcome Welcome'])
})

test('Mail.fake() dispatches neither', async () => {
  const seen = record()
  Mail.fake()
  await Mail.send(new Welcome())
  expect(seen).toEqual([])
})
