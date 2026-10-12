import { MailManager, type Application, type Content, type Envelope, type Mailable, type Mailer, type SentMessage } from '@orieljs/contracts'
import { MailFake, SHOULD_QUEUE } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class OrderShipped implements Mailable {
  constructor(readonly orderId = 1) {}
  async envelope(): Promise<Envelope> {
    return { subject: `Order ${this.orderId} shipped`, to: [{ email: 'ann@example.com', name: 'Ann' }] }
  }
  content(): Content {
    return { view: 'mail.shipped' }
  }
}

/** Queueable the structural way (a ShouldQueue option), like `class X extends Mailable { queue = 'mail' }`. */
class WeeklyDigest implements Mailable {
  queue = 'mail'
  envelope(): Envelope {
    return { subject: 'Digest' }
  }
  content(): Content {
    return { htmlString: '<p>digest</p>' }
  }
}

class Welcome implements Mailable {
  envelope(): Envelope {
    return { subject: 'Welcome', cc: ['team@example.com'] }
  }
  content(): Content {
    return { htmlString: 'hi' }
  }
}
Object.defineProperty(Welcome.prototype, SHOULD_QUEUE, { value: true })

class RealMail implements MailManager {
  readonly sent: Mailable[] = []
  mailer(): Mailer { return this }
  to() { return undefined as never }
  async send(mailable: Mailable): Promise<SentMessage | undefined> { this.sent.push(mailable); return undefined }
  async sendNow(mailable: Mailable): Promise<SentMessage | undefined> { this.sent.push(mailable); return undefined }
  async queue(): Promise<void> {}
  extend(): void {}
}

class MailTest extends KernelTest {
  real = new RealMail()
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.real = new RealMail()
    app.instance(MailManager, this.real)
  }
}

const t = MailTest.boot()
const mail = () => t.app.make(MailManager)

describe('MailFake', () => {
  test('records sent mailables with resolved recipients; nothing reaches the real mailer', async () => {
    const fake = MailFake.fake()
    await mail().to('bo@example.com').cc({ address: 'boss@example.com', name: 'Boss' }).bcc(['audit@example.com']).send(new OrderShipped(7))
    await mail().send(new OrderShipped(8))
    expect(t.real.sent).toEqual([])
    fake.assertSent(OrderShipped)
    fake.assertSent(OrderShipped, 2)
    fake.assertSent(OrderShipped, (mailable, record) => mailable.orderId === 7 && record.hasTo('bo@example.com') && record.hasCc('boss@example.com') && record.hasBcc('audit@example.com'))
    fake.assertSent(OrderShipped, (_mailable, record) => record.hasTo({ email: 'ann@example.com', name: 'Ann' }) && record.hasSubject('Order 8 shipped'))
    fake.assertNotSent(OrderShipped, (mailable) => mailable.orderId === 9)
    fake.assertNotSent(Welcome)
    fake.assertSentCount(2)
    fake.assertNothingQueued()
    expect(fake.sent(OrderShipped).map((m) => m.orderId)).toEqual([7, 8])
    expect(() => fake.assertSentTimes(OrderShipped, 1)).toThrow('was sent 2 times instead of 1 times')
    expect(() => fake.assertNotSent(OrderShipped)).toThrow('The unexpected [OrderShipped] mailable was sent.')
    expect(() => fake.assertNothingSent()).toThrow('The following mailables were sent unexpectedly:\n\n- OrderShipped\n- OrderShipped')
  })

  test('queueable mailables sent with send() count as queued (the Queue/Bus rule), with a hint', async () => {
    const fake = MailFake.fake()
    await mail().send(new WeeklyDigest())
    await mail().to('a@example.com').send(new Welcome())
    fake.assertQueued(WeeklyDigest)
    fake.assertQueued(Welcome, (_mailable, record) => record.hasTo('a@example.com') && record.hasCc('team@example.com'))
    fake.assertNothingSent()
    fake.assertQueuedCount(2)
    expect(() => fake.assertSent(WeeklyDigest)).toThrow('did you mean assertQueued()?')
  })

  test('sendNow() counts as sent, even for a queueable mailable, through the manager, a mailer or PendingMail', async () => {
    const fake = MailFake.fake()
    await mail().sendNow(new WeeklyDigest())
    await mail().mailer('postmark').sendNow(new OrderShipped(4))
    await mail().to('a@example.com').sendNow(new Welcome())
    fake.assertSent(WeeklyDigest)
    fake.assertSent(OrderShipped, (_m, record) => record.mailer === 'postmark')
    fake.assertSent(Welcome, (_m, record) => record.hasTo('a@example.com'))
    fake.assertNothingQueued()
    expect(t.real.sent).toEqual([])
  })

  test('queue(), later() and named mailers', async () => {
    const fake = MailFake.fake()
    await mail().queue(new OrderShipped())
    await mail().to('x@example.com').later(60, new OrderShipped(2))
    await mail().mailer('postmark').send(new OrderShipped(3))
    fake.assertQueued(OrderShipped, 2)
    fake.assertQueued(OrderShipped, (_m, record) => record.delay === 60)
    fake.assertSent(OrderShipped, (_m, record) => record.mailer === 'postmark')
    fake.assertOutgoingCount(3)
    fake.assertNotQueued(Welcome)
    expect(fake.hasQueued(OrderShipped) && fake.hasSent(OrderShipped)).toBe(true)
    expect(() => fake.assertNothingOutgoing()).toThrow()
    expect(() => fake.assertQueued(Welcome)).toThrow('The expected [Welcome] mailable was not queued.')
  })

  test('the next test has the real mailer again; extend() on the fake is a no-op', async () => {
    expect(mail()).toBe(t.real)
    const fake = MailFake.fake()
    fake.extend('ses', () => ({ send: async () => ({ messageId: '', message: {} as never }) }))
    fake.assertNothingOutgoing()
    expect(MailFake.fake().manager).toBe(t.real)
  })
})
