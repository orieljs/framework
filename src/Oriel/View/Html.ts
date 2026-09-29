import type { Htmlable } from '@orieljs/contracts'

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }
const UNSAFE = /[&<>"']/g

/** Markup that must not be escaped again (Laravel's Illuminate\Support\HtmlString). */
export class HtmlString implements Htmlable {
  constructor(private readonly html: string = '') {}

  toHtml(): string {
    return this.html
  }

  toString(): string {
    return this.html
  }

  isEmpty(): boolean {
    return this.html === ''
  }
}

/** Marks trusted markup so the renderer emits it unescaped: {raw(markdownHtml)}. Never pass user input. */
export function raw(html: string): HtmlString {
  return new HtmlString(html)
}

export function isHtmlable(value: unknown): value is Htmlable {
  return typeof value === 'object' && value !== null && typeof (value as Htmlable).toHtml === 'function'
}

/** Laravel's e(): htmlspecialchars(ENT_QUOTES, double-encode). Htmlable values pass through; null is ''. */
export function e(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (isHtmlable(value)) return value.toHtml()
  return String(value).replace(UNSAFE, (char) => ESCAPES[char]!)
}
