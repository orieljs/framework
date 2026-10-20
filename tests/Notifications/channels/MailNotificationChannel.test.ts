import { MailManager as MailManagerToken, type Mailable, type MailManager, type Notifiable, type Notification } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { MailMessage, MailNotificationChannel, MailUnavailableError, UnrenderableNotificationMailError } from '@orieljs/notifications'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

function bootMail(): { sent: Mailable[] } {
  const sent: Mailable[] = []
  // Only sendNow(): send() would queue a queueable mailable a second time.
  const manager = {
    sendNow: vi.fn(async (mailable: Mailable) => {
      sent.push(mailable)
      return { messageId: 'x', message: {} }
    }),
  } as unknown as MailManager
  const container = new Container()
  container.instance(MailManagerToken, manager)
  Container.setInstance(container)
  return { sent }
}

const ann: Notifiable = { routeNotificationFor: (channel) => (channel === 'mail' ? 'ann@example.com' : undefined) }

test('a Mailable result is sent as-is, at once, through MailManager.sendNow()', async () => {
  const { sent } = bootMail()
  const mailable: Mailable = {
    envelope: async () => ({ subject: 'Hi', to: [{ address: 'ann@example.com' }] }),
    content: async () => ({ htmlString: '<p>Hi</p>' }),
  }
  const notification: Notification = { via: () => ['mail'], toMail: async () => mailable }
  await new MailNotificationChannel().send(ann, notification)
  expect(sent).toEqual([mailable])
})

test('a MailMessage result is wrapped as a Mailable and routed via routeNotificationFor("mail")', async () => {
  const { sent } = bootMail()
  const message = new MailMessage().subject('Reset').line('Click below').action('Reset', 'https://x.test/reset')
  const notification: Notification = { via: () => ['mail'], toMail: async () => message }
  await new MailNotificationChannel().send(ann, notification)
  expect(sent).toHaveLength(1)
  const envelope = await sent[0]!.envelope()
  expect(envelope).toMatchObject({ subject: 'Reset', to: ['ann@example.com'] })
  const content = await sent[0]!.content()
  expect(content.htmlString).toContain('Click below')
  expect(content.textString).toContain('Reset: https://x.test/reset')
})

test("ResetPassword's exact plain shape is accepted", async () => {
  const { sent } = bootMail()
  const plain = {
    subject: 'Reset Password Notification',
    lines: ['You are receiving this email because we received a password reset request for your account.'],
    actionText: 'Reset Password',
    actionUrl: '/reset-password/tok?email=ann%40example.com',
    outroLines: [
      'This password reset link will expire in 60 minutes.',
      'If you did not request a password reset, no further action is required.',
    ],
  }
  const notification: Notification = { via: () => ['mail'], toMail: async () => plain }
  await new MailNotificationChannel().send(ann, notification)
  expect(sent).toHaveLength(1)
  const envelope = await sent[0]!.envelope()
  expect(envelope.subject).toBe('Reset Password Notification')
  const content = await sent[0]!.content()
  expect(content.htmlString).toContain('Reset Password')
  expect(content.htmlString).toContain('/reset-password/tok?email=ann%40example.com')
  expect(content.htmlString).toContain('This password reset link will expire in 60 minutes.')
  expect(content.textString).toContain('Reset Password: /reset-password/tok?email=ann%40example.com')
})

test('no mail route and no Mailable: silently does nothing (matches Laravel)', async () => {
  const { sent } = bootMail()
  const noRoute: Notifiable = { routeNotificationFor: () => undefined }
  const notification: Notification = { via: () => ['mail'], toMail: async () => ({ lines: ['hi'] }) }
  await new MailNotificationChannel().send(noRoute, notification)
  expect(sent).toHaveLength(0)
})

test('a notification with no toMail() throws UnrenderableNotificationMailError', async () => {
  bootMail()
  const notification: Notification = { via: () => ['mail'] }
  await expect(new MailNotificationChannel().send(ann, notification)).rejects.toThrow(UnrenderableNotificationMailError)
})

test('an unrecognized toMail() shape throws UnrenderableNotificationMailError', async () => {
  bootMail()
  const notification: Notification = { via: () => ['mail'], toMail: async () => 'nope' }
  await expect(new MailNotificationChannel().send(ann, notification)).rejects.toThrow(UnrenderableNotificationMailError)
})

test('with no MailManager bound, throws MailUnavailableError', async () => {
  const notification: Notification = { via: () => ['mail'], toMail: async () => ({ lines: ['hi'] }) }
  await expect(new MailNotificationChannel().send(ann, notification)).rejects.toThrow(MailUnavailableError)
})

test("without subject(), the subject is the notification's class name in words; reply-to and attachments go through", async () => {
  const { sent } = bootMail()
  class InvoicePaid implements Notification {
    via() {
      return ['mail']
    }
    async toMail() {
      return new MailMessage().line('Paid.').replyTo('billing@example.com').attachData('x', 'invoice.txt')
    }
  }
  await new MailNotificationChannel().send(ann, new InvoicePaid())
  const envelope = await sent[0]!.envelope()
  expect(envelope.subject).toBe('Invoice Paid')
  expect(envelope.replyTo).toEqual(['billing@example.com'])
  expect(await sent[0]!.attachments?.()).toEqual([{ name: 'invoice.txt', data: 'x' }])
})
