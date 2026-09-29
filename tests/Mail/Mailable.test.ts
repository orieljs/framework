import type { Attachment } from '@orieljs/contracts'
import { Mailable } from '@orieljs/mail'
import { expect, test, vi } from 'vitest'

class WelcomeMail extends Mailable {
  constructor(private readonly name: string) {
    super()
  }
  override async envelope() {
    return { subject: `Welcome, ${this.name}`, to: [{ address: 'ann@example.com' }] }
  }
  override async content() {
    return { htmlString: `<p>Hi ${this.name}</p>` }
  }
}

test('new-style mailables just override envelope()/content()/attachments()', async () => {
  const mail = new WelcomeMail('Ann')
  expect(await mail.envelope()).toEqual({ subject: 'Welcome, Ann', to: [{ address: 'ann@example.com' }] })
  expect(await mail.content()).toEqual({ htmlString: '<p>Hi Ann</p>' })
  expect(await mail.attachments()).toEqual([])
})

class LegacyInvoiceMail extends Mailable {
  override build() {
    this.subject('Your invoice').view('emails.invoice').with('total', 42).attach({ name: 'invoice.pdf' } as Attachment)
  }
}

test('legacy build() style: subject()/view()/with()/attach() feed the default envelope()/content()/attachments()', async () => {
  const mail = new LegacyInvoiceMail()
  expect(await mail.envelope()).toEqual({ subject: 'Your invoice', from: undefined })
  expect(await mail.content()).toEqual({ view: 'emails.invoice', text: undefined, htmlString: undefined, with: { total: 42 } })
  expect(await mail.attachments()).toEqual([{ name: 'invoice.pdf' }])
})

test('build() runs exactly once even though envelope()/content()/attachments() are all called', async () => {
  const build = vi.fn()
  class OnceMail extends Mailable {
    override build = build
  }
  const mail = new OnceMail()
  await mail.envelope()
  await mail.content()
  await mail.attachments()
  expect(build).toHaveBeenCalledOnce()
})

test('from(), text() and html() are also fluent', async () => {
  class FluentMail extends Mailable {
    override build() {
      this.from('hello@example.com').text('emails.plain').html('<b>hi</b>')
    }
  }
  const mail = new FluentMail()
  expect(await mail.envelope()).toEqual({ subject: undefined, from: 'hello@example.com' })
  expect(await mail.content()).toEqual({ view: undefined, text: 'emails.plain', htmlString: '<b>hi</b>', with: {} })
})
