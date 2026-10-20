/*!
 * Laravel's default notification mail (the `notifications::email` view in the `mail::` markdown components with the
 * `default` theme), as Laravel 12 sends it: the same HTML, with the theme's CSS inlined as CssToInlineStyles inlines
 * it, and the same plain-text part. The lines are plain text (escaped), not Markdown.
 *
 * laravel/framework: Copyright (c) Taylor Otwell
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 * rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
 * Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 * WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

export type MailLevel = 'info' | 'success' | 'error'

export interface NotificationMailContent {
  level: MailLevel
  greeting: string | undefined
  introLines: readonly string[]
  actionText: string | undefined
  actionUrl: string | undefined
  outroLines: readonly string[]
  salutation: string | undefined
  appName: string
  appUrl: string
  year: number
}

/** The base rule of the theme (`body *`), which every element gets first. */
const BASE =
  "box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol'; position: relative;"

const style = (rules = ''): string => `style="${BASE}${rules === '' ? '' : ` ${rules}`}"`

const PREMAILER_FULL = '-premailer-cellpadding: 0; -premailer-cellspacing: 0; -premailer-width: 100%;'
const PREMAILER_570 = '-premailer-cellpadding: 0; -premailer-cellspacing: 0; -premailer-width: 570px;'
const PARAGRAPH = style('font-size: 16px; line-height: 1.5em; margin-top: 0; text-align: left;')

/** The theme's button colours: `.button-primary`, `.button-success`, `.button-error`. */
const BUTTON_COLORS: Record<MailLevel, { name: string; color: string }> = {
  info: { name: 'primary', color: '#2d3748' },
  success: { name: 'success', color: '#48bb78' },
  error: { name: 'error', color: '#e53e3e' },
}

/** Text content: &, < and > (quotes stay as written, as Laravel's output has them). */
const text = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** An attribute value: the text characters and the double quote. */
const attribute = (value: string): string => text(value).replace(/"/g, '&quot;')

/** Laravel's displayableActionUrl: the URL without a mailto: or tel: scheme. */
const displayable = (url: string): string => url.replace(/mailto:|tel:/g, '')

/**
 * CommonMark's isLinkPotentiallyUnsafe, which drops the subcopy link's href (Laravel's Markdown sets
 * `allow_unsafe_links` off). It tests the destination CommonMark parsed, so the leading spaces and line break the
 * parser skips are skipped here too. A URL with other leading control characters or space, or a tab or line break
 * inside, is not a link destination at all (Laravel shows no link), and a browser would still run it, so those are
 * skipped as well rather than kept as a live href.
 */
const isUnsafeLink = (url: string): boolean => {
  const destination = url.replace(/^[\x00-\x20]+/, '').replace(/[\t\n\r]/g, '')
  return /^javascript:|vbscript:|file:|data:/i.test(destination) && !/^data:image\/(?:png|gif|jpeg|webp)/i.test(destination)
}

const HEAD = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
<title>{{title}}</title>
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<style>
@media only screen and (max-width: 600px) {
.inner-body {
width: 100% !important;
}

.footer {
width: 100% !important;
}
}

@media only screen and (max-width: 500px) {
.button {
width: 100% !important;
}
}
</style>

</head>`

function button(label: string, url: string, level: MailLevel): string {
  const { name, color } = BUTTON_COLORS[level]
  const look = `-webkit-text-size-adjust: none; border-radius: 4px; color: #fff; display: inline-block; overflow: hidden; text-decoration: none; background-color: ${color}; border-bottom: 8px solid ${color}; border-left: 18px solid ${color}; border-right: 18px solid ${color}; border-top: 8px solid ${color}; word-break: break-all;`
  return [
    `<table class="action" align="center" width="100%" cellpadding="0" cellspacing="0" role="presentation" ${style(`${PREMAILER_FULL} margin: 30px auto; padding: 0; text-align: center; width: 100%; float: unset;`)}>`,
    '<tr>',
    `<td align="center" ${style()}>`,
    `<table width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" ${style()}>`,
    '<tr>',
    `<td align="center" ${style()}>`,
    `<table border="0" cellpadding="0" cellspacing="0" role="presentation" ${style()}>`,
    '<tr>',
    `<td ${style()}>`,
    `<a href="${attribute(url)}" class="button button-${name}" target="_blank" rel="noopener" ${style(look)}>${text(label)}</a>`,
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
  ].join('\n')
}

function subcopy(label: string, url: string): string {
  const link = `<a ${isUnsafeLink(url) ? '' : `href="${attribute(url)}" `}${style('color: #3869d4; word-break: break-all;')}>${text(displayable(url))}</a>`
  return [
    `<table class="subcopy" width="100%" cellpadding="0" cellspacing="0" role="presentation" ${style('border-top: 1px solid #e8e5ef; margin-top: 25px; padding-top: 25px;')}>`,
    '<tr>',
    `<td ${style()}>`,
    `<p ${style('line-height: 1.5em; margin-top: 0; text-align: left; font-size: 14px;')}>If you're having trouble clicking the "${text(label)}" button, copy and paste the URL below`,
    `into your web browser: <span class="break-all" ${style('word-break: break-all;')}>${link}</span></p>`,
    '',
    '</td>',
    '</tr>',
    '</table>',
  ].join('\n')
}

function greetingOf(content: NotificationMailContent): string {
  if (content.greeting !== undefined && content.greeting !== '') return content.greeting
  return content.level === 'error' ? 'Whoops!' : 'Hello!'
}

function hasAction(content: NotificationMailContent): content is NotificationMailContent & { actionText: string; actionUrl: string } {
  return content.actionText !== undefined && content.actionUrl !== undefined
}

/** The HTML part, byte for byte the markup Laravel 12 sends for the same message. */
function html(content: NotificationMailContent): string {
  const salutation =
    content.salutation === undefined || content.salutation === ''
      ? `Regards,<br>\n${text(content.appName)}`
      : text(content.salutation).replace(/\r?\n/g, '<br>\n')
  const body = [
    `<h1 ${style('color: #3d4852; font-size: 18px; font-weight: bold; margin-top: 0; text-align: left;')}>${text(greetingOf(content))}</h1>`,
    ...content.introLines.map((line) => `<p ${PARAGRAPH}>${text(line)}</p>`),
    ...(hasAction(content) ? [button(content.actionText, content.actionUrl, content.level)] : []),
    ...content.outroLines.map((line) => `<p ${PARAGRAPH}>${text(line)}</p>`),
    `<p ${PARAGRAPH}>${salutation}</p>`,
  ].join('\n')
  const after = hasAction(content) ? `${subcopy(content.actionText, content.actionUrl)}\n` : '\n'
  return [
    HEAD.replace('{{title}}', () => text(content.appName)),
    `<body ${style('-webkit-text-size-adjust: none; background-color: #ffffff; color: #718096; height: 100%; line-height: 1.4; margin: 0; padding: 0; width: 100% !important;')}>`,
    '',
    `<table class="wrapper" width="100%" cellpadding="0" cellspacing="0" role="presentation" ${style(`${PREMAILER_FULL} background-color: #edf2f7; margin: 0; padding: 0; width: 100%;`)}>`,
    '<tr>',
    `<td align="center" ${style()}>`,
    `<table class="content" width="100%" cellpadding="0" cellspacing="0" role="presentation" ${style(`${PREMAILER_FULL} margin: 0; padding: 0; width: 100%;`)}>`,
    '<tr>',
    `<td class="header" ${style('padding: 25px 0; text-align: center;')}>`,
    `<a href="${attribute(content.appUrl)}" ${style('color: #3d4852; font-size: 19px; font-weight: bold; text-decoration: none; display: inline-block;')}>`,
    text(content.appName),
    '</a>',
    '</td>',
    '</tr>',
    '',
    '<!-- Email Body -->',
    '<tr>',
    `<td class="body" width="100%" cellpadding="0" cellspacing="0" ${style(`${PREMAILER_FULL} background-color: #edf2f7; border-bottom: 1px solid #edf2f7; border-top: 1px solid #edf2f7; margin: 0; padding: 0; width: 100%; border: hidden !important;`)}>`,
    `<table class="inner-body" align="center" width="570" cellpadding="0" cellspacing="0" role="presentation" ${style(`${PREMAILER_570} background-color: #ffffff; border-color: #e8e5ef; border-radius: 2px; border-width: 1px; box-shadow: 0 2px 0 rgba(0, 0, 150, 0.025), 2px 4px 0 rgba(0, 0, 150, 0.015); margin: 0 auto; padding: 0; width: 570px;`)}>`,
    '<!-- Body content -->',
    '<tr>',
    `<td class="content-cell" ${style('max-width: 100vw; padding: 32px;')}>`,
    `${body}\n\n\n${after}</td>`,
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '',
    '<tr>',
    `<td ${style()}>`,
    `<table class="footer" align="center" width="570" cellpadding="0" cellspacing="0" role="presentation" ${style(`${PREMAILER_570} margin: 0 auto; padding: 0; text-align: center; width: 570px;`)}>`,
    '<tr>',
    `<td class="content-cell" align="center" ${style('max-width: 100vw; padding: 32px;')}>`,
    `<p ${style('line-height: 1.5em; margin-top: 0; color: #b0adc5; font-size: 12px; text-align: center;')}>© ${content.year} ${text(content.appName)}. All rights reserved.</p>`,
    '',
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n')
}

/** The plain-text part, as Laravel's text components write it. */
function plain(content: NotificationMailContent): string {
  const parts = [`${content.appName}: ${content.appUrl}`, `# ${greetingOf(content)}`, ...content.introLines]
  if (hasAction(content)) parts.push(`${content.actionText}: ${content.actionUrl}`)
  parts.push(...content.outroLines)
  parts.push(content.salutation === undefined || content.salutation === '' ? `Regards,\n${content.appName}` : content.salutation)
  if (hasAction(content)) {
    parts.push(
      `If you're having trouble clicking the "${content.actionText}" button, copy and paste the URL below\ninto your web browser: [${displayable(content.actionUrl)}](${content.actionUrl})`,
    )
  }
  parts.push(`© ${content.year} ${content.appName}. All rights reserved.`)
  return `${parts.join('\n\n')}\n`
}

export function renderNotificationMail(content: NotificationMailContent): { html: string; text: string } {
  return { html: html(content), text: plain(content) }
}
