import { ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { MailMessage } from '@orieljs/notifications'
import { expect, test } from 'vitest'

test('greeting/line/action/salutation render to HTML and text', () => {
  const message = new MailMessage()
    .greeting('Hi Ann,')
    .line('Your invoice is ready.')
    .action('View Invoice', 'https://app.test/invoices/1')
    .line('Thanks for your business!')
    .salutation('Cheers,\nThe Team')

  const { html, text } = message.render()
  expect(html).toContain('Hi Ann,')
  expect(html).toContain('Your invoice is ready.')
  expect(html).toContain('<a href="https://app.test/invoices/1" class="button" target="_blank">View Invoice</a>')
  expect(html).toContain('Thanks for your business!')
  expect(html).toContain('Cheers,<br>The Team')

  expect(text).toBe(
    [
      'Hi Ann,',
      'Your invoice is ready.',
      'View Invoice: https://app.test/invoices/1',
      'Thanks for your business!',
      'Cheers,\nThe Team',
    ].join('\n\n'),
  )
})

test('line() before action() goes to the intro; after, to the outro', () => {
  const message = new MailMessage().line('before').action('Go', 'https://x.test').line('after')
  expect(message.introLines).toEqual(['before'])
  expect(message.outroLines).toEqual(['after'])
})

test('no greeting defaults to "Hello!"; no salutation defaults to "Regards," and the app name (config app.name)', () => {
  const { text } = new MailMessage().line('Just a note.').render()
  expect(text.startsWith('Hello!')).toBe(true)
  expect(text.endsWith('Regards,\nOriel')).toBe(true)
  const container = new Container()
  container.instance(ConfigRepository, new Repository({ app: { name: 'Acme' } }))
  const rendered = container.run(() => new MailMessage().line('Hi.').render())
  expect(rendered.text.endsWith('Regards,\nAcme')).toBe(true)
  expect(rendered.html).toContain('<p>Regards,<br>Acme</p>')
  expect(new MailMessage().salutation('Cheers').render().text.endsWith('Cheers')).toBe(true)
})

test('subject/from/to/cc/bcc are recorded for the mail channel to read', () => {
  const message = new MailMessage()
    .subject('Invoice')
    .from('billing@example.com')
    .to('ann@example.com')
    .cc('boss@example.com')
    .bcc('audit@example.com')
  expect(message.subjectLine).toBe('Invoice')
  expect(message.fromAddress).toBe('billing@example.com')
  expect(message.toAddresses).toEqual(['ann@example.com'])
  expect(message.ccAddresses).toEqual(['boss@example.com'])
  expect(message.bccAddresses).toEqual(['audit@example.com'])
})

test('HTML special characters are escaped', () => {
  const { html } = new MailMessage().line('<script>alert(1)</script> & "quotes"').render()
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;')
  expect(html).not.toContain('<script>alert(1)</script>')
})
