import { MailManager, type Application, type Content, type Envelope, type Mailable, type Mailer, type SentMessage, type ShouldQueue } from '@orieljs/contracts'
import { isQueueable, MailFake } from '@orieljs/testing'
import { expect, test } from 'vitest'
import { KernelTest } from './support/app'

/** Laravel's `class OrderShipped extends Mailable implements ShouldQueue`. */
class OrderShipped implements Mailable, ShouldQueue {
  readonly shouldQueue = true
  envelope(): Envelope {
    return { subject: 'Shipped', to: ['ann@example.com'] }
  }
  content(): Content {
    return { htmlString: '<p>shipped</p>' }
  }
}

class RealMail implements MailManager {
  mailer(): Mailer {
    return this
  }
  to() {
    return undefined as never
  }
  async send(): Promise<SentMessage | undefined> {
    return undefined
  }
  async sendNow(): Promise<SentMessage | undefined> {
    return undefined
  }
  async queue(): Promise<void> {}
  extend(): void {}
}

class MailTest extends KernelTest {
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    app.instance(MailManager, new RealMail())
  }
}

const t = MailTest.boot()

test("the fakes' isQueueable() reads ShouldQueue's marker, like Bus's", () => {
  expect(isQueueable(new OrderShipped())).toBe(true)
  expect(isQueueable({ shouldQueue: true, handle() {} })).toBe(true)
  expect(isQueueable(Object.create({ shouldQueue: true }) as object)).toBe(true)
  expect(isQueueable({ shouldQueue: false, handle() {} })).toBe(false)
})

test('Mail.fake(): a ShouldQueue mailable passed to send() is recorded as queued, not sent', async () => {
  const fake = MailFake.fake()
  await t.app.make(MailManager).send(new OrderShipped())
  fake.assertQueued(OrderShipped)
  fake.assertNotSent(OrderShipped)
})
