import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Repository } from '@orieljs/config'
import { ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { MailMessage } from '@orieljs/notifications'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

/** Laravel 12.28.1's own output for the same messages (notifications::email through Markdown::render()). */
const laravel = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures/laravel-mail', name), 'utf8')

const app = () => {
  const container = new Container()
  container.instance(ConfigRepository, new Repository({ app: { name: 'Oriel', url: 'http://localhost' } }))
  return container
}
const render = (message: MailMessage) => app().run(() => message.render())

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00Z'), toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())

const variants: Record<string, () => MailMessage> = {
  reset: () =>
    new MailMessage()
      .line('You are receiving this email because we received a password reset request for your account.')
      .action('Reset Password', 'https://example.com/reset/abc?email=a%40b.c')
      .line('This password reset link will expire in 60 minutes.')
      .line('If you did not request a password reset, no further action is required.'),
  error: () => new MailMessage().error().line('Your payment failed.').action('Update card', 'https://example.com/billing'),
  success: () =>
    new MailMessage().success().greeting('Hi Ann,').line('Your export is ready.').action('Download', 'https://example.com/a?x=1&y=2').salutation('Thanks, the team'),
  plain: () => new MailMessage().greeting('Hello Ann').line('Just a note.').line('A second line.'),
}

describe("the notification mail is Laravel's default template", () => {
  test.each(Object.keys(variants))('%s: the HTML and the text are what Laravel 12 sends', (variant) => {
    const { html, text } = render(variants[variant]!())
    expect(html).toBe(laravel(`${variant}.html`))
    expect(text).toBe(laravel(`${variant}.txt`))
  })

  test('the header and footer name the app from config, and the year is this year', () => {
    const container = new Container()
    container.instance(ConfigRepository, new Repository({ app: { name: 'Acme', url: 'https://acme.test' } }))
    const { html, text } = container.run(() => new MailMessage().line('Hi.').render())
    expect(html).toContain('<a href="https://acme.test" style="')
    expect(html).toContain('>\nAcme\n</a>')
    expect(html).toContain('© 2026 Acme. All rights reserved.')
    expect(text.startsWith('Acme: https://acme.test\n\n# Hello!\n\nHi.\n\nRegards,\nAcme\n\n')).toBe(true)
  })

  test('text is escaped in the HTML, the action text and URL included; the text part keeps it as written', () => {
    const { html, text } = render(
      new MailMessage().greeting('Tom & Jerry <3').line(`Tom & Jerry's <b>show</b> "quoted"`).action('Open <it>', 'https://example.com/?a=1&b="2"'),
    )
    expect(html).toContain('>Tom &amp; Jerry &lt;3</h1>')
    expect(html).toContain(`>Tom &amp; Jerry's &lt;b&gt;show&lt;/b&gt; "quoted"</p>`)
    expect(html).toContain('<a href="https://example.com/?a=1&amp;b=&quot;2&quot;" class="button button-primary"')
    expect(html).toContain('>Open &lt;it&gt;</a>')
    expect(html).toContain('clicking the "Open &lt;it&gt;" button')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<it>')
    expect(text).toContain(`# Tom & Jerry <3\n\nTom & Jerry's <b>show</b> "quoted"\n\nOpen <it>: https://example.com/?a=1&b="2"`)
  })

  test("a mailto: or tel: action shows without its scheme in the subcopy, as Laravel's displayableActionUrl", () => {
    const { html, text } = render(new MailMessage().line('Call us.').action('Call', 'tel:+15550100'))
    expect(html).toContain('<a href="tel:+15550100" style="')
    expect(html).toContain('>+15550100</a></span>')
    expect(text).toContain('into your web browser: [+15550100](tel:+15550100)')
  })

  /** The subcopy's link as Laravel 12 renders it when CommonMark (allow_unsafe_links off) drops the href. */
  const LINK_WITHOUT_HREF =
    "<span class=\"break-all\" style=\"box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol'; position: relative; word-break: break-all;\"><a style=\"box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol'; position: relative; color: #3869d4; word-break: break-all;\">"

  test.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    '  javascript:alert(1)',
    '\njavascript:alert(1)',
    'https://example.com/?next=vbscript:x',
    'FILE:///etc/passwd',
    'data:text/html;base64,PGI+',
    'data:image/svg+xml;base64,PHN2Zz4=',
  ])('an unsafe action URL (%j) has no href in the subcopy, as CommonMark renders it', (url) => {
    const { html, text } = render(new MailMessage().line('Hi.').action('Go', url))
    expect(html).toContain(`${LINK_WITHOUT_HREF}${url}</a></span>`)
    expect(text).toContain(`into your web browser: [${url}](${url})`)
  })

  test('the button keeps an unsafe href, as Laravel\'s button component prints it', () => {
    const { html } = render(new MailMessage().line('Hi.').action('Go', 'javascript:alert(1)'))
    expect(html).toContain('<a href="javascript:alert(1)" class="button button-primary"')
  })

  test('a scheme split by a tab, which a browser still runs, has no href in the subcopy either', () => {
    const { html } = render(new MailMessage().line('Hi.').action('Go', 'java\tscript:alert(1)'))
    expect(html).toContain(`${LINK_WITHOUT_HREF}java\tscript:alert(1)</a></span>`)
  })

  test.each(['data:image/png;base64,iVBOR', 'DATA:IMAGE/PNG;base64,iVBOR', 'https://example.com/?u=javascript:x'])(
    'a safe action URL (%s) keeps its href in the subcopy',
    (url) => {
      const { html } = render(new MailMessage().line('Hi.').action('Go', url))
      expect(html).toContain(`<span class="break-all" style="`)
      expect(html).toMatch(new RegExp(`<a href="${url.replace(/[.?+/]/g, '\\$&')}" style="[^"]+">${url.replace(/[.?+/]/g, '\\$&')}</a></span>`))
    },
  )

  test('the app name is taken as written in the title, header, footer and salutation, $ patterns and markup included', () => {
    const name = "Shop$'s $& $$ <b>x</b>"
    const shown = "Shop$'s $&amp; $$ &lt;b&gt;x&lt;/b&gt;"
    const container = new Container()
    container.instance(ConfigRepository, new Repository({ app: { name, url: 'https://shop.test' } }))
    const { html, text } = container.run(() => new MailMessage().line('Hi.').render())
    expect(html).toContain(`<title>${shown}</title>\n<meta name="viewport"`)
    expect(html.match(/<head>/g)).toHaveLength(1)
    expect(html).toContain(`>\n${shown}\n</a>`)
    expect(html).toContain(`>Regards,<br>\n${shown}</p>`)
    expect(html).toContain(`>© 2026 ${shown}. All rights reserved.</p>`)
    expect(html).not.toContain('<b>')
    expect(text).toBe(`${name}: https://shop.test\n\n# Hello!\n\nHi.\n\nRegards,\n${name}\n\n© 2026 ${name}. All rights reserved.\n`)
  })

  test('a salutation over two lines keeps its line break', () => {
    const { html, text } = render(new MailMessage().line('Hi.').salutation('Cheers,\nThe Team'))
    expect(html).toContain('>Cheers,<br>\nThe Team</p>')
    expect(text).toContain('\n\nCheers,\nThe Team\n\n© 2026')
  })
})

describe("MailMessage's other members, as Laravel's", () => {
  test('level(), success() and error() pick the button colour; error() greets with "Whoops!"', () => {
    expect(new MailMessage().levelName).toBe('info')
    expect(new MailMessage().success().levelName).toBe('success')
    expect(new MailMessage().level('error').levelName).toBe('error')
    expect(render(new MailMessage().level('success').action('Go', 'https://x.test')).html).toContain('class="button button-success"')
    expect(render(new MailMessage().level('info').action('Go', 'https://x.test')).html).toContain('class="button button-primary"')
    expect(render(new MailMessage().error().greeting('Hi')).html).toContain('>Hi</h1>')
  })

  test('lineIf() and linesIf() add their lines only when the condition holds', () => {
    const message = new MailMessage().lineIf(false, 'hidden').lineIf(true, 'shown').linesIf(true, ['a', 'b']).linesIf(false, ['c']).action('Go', 'https://x.test').lineIf(true, 'after')
    expect(message.introLines).toEqual(['shown', 'a', 'b'])
    expect(message.outroLines).toEqual(['after'])
  })

  test('replyTo(), attach() and attachData() are recorded for the mail channel', () => {
    const message = new MailMessage()
      .replyTo('help@example.com')
      .replyTo([{ address: 'ops@example.com', name: 'Ops' }])
      .attach('/srv/files/report.pdf')
      .attach('/srv/files/a.csv', { as: 'export.csv', mime: 'text/csv' })
      .attachData('hello', 'hello.txt', { mime: 'text/plain' })
    expect(message.replyToAddresses).toEqual(['help@example.com', { address: 'ops@example.com', name: 'Ops' }])
    expect(message.attachments).toEqual([
      { name: 'report.pdf', path: '/srv/files/report.pdf' },
      { name: 'export.csv', path: '/srv/files/a.csv', mime: 'text/csv' },
      { name: 'hello.txt', data: 'hello', mime: 'text/plain' },
    ])
  })
})
