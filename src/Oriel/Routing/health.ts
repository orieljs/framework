import { ConfigRepository, EventDispatcher, ExceptionHandler, type Container } from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'

/**
 * Dispatched by the health route (`/up`) on every request (Laravel's DiagnosingHealth event). A listener checks
 * something the application needs, such as the database or the cache, and throws when it fails: `/up` then answers
 * 500 with "Application experiencing problems", and the exception is reported.
 *
 *   Event.listen(DiagnosingHealth, async () => { await DB.select('select 1') })
 */
export class DiagnosingHealth {}

export interface HealthPage {
  /** False when a check failed: the page says so and the status is 500 (default true). */
  healthy?: boolean
  /** How long the request took, shown when given. */
  milliseconds?: number
  /** The page title (default "Oriel"). */
  appName?: string
}

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

// The Oriel style: dark canvas, one Graphite block, the system fonts, flat. Green and red are the status dot only.
const STYLE =
  ':root{color-scheme:dark}*{box-sizing:border-box;margin:0}html{background:#05050b}' +
  'body{min-height:100vh;display:grid;place-items:center;padding:20px;background:#1a1a1a;color:#fff;' +
  'font:400 16px/1.7 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
  'main{display:flex;align-items:center;gap:20px;width:100%;max-width:640px;padding:20px 32px;border-radius:18px;background:#212121}' +
  '.dot{flex:none;width:12px;height:12px;border-radius:50%;background:#74ec5a}.dot.down{background:#ff3543}' +
  'h1{font-size:21px;line-height:1.4;font-weight:600}p{color:#a3a3a3}.time{color:#ba94ff}'

/**
 * The health route's page (Laravel's health-up view): "Application up", or "Application experiencing problems" with
 * status 500. Self-contained HTML with inline CSS: it loads nothing, so it answers even when the assets don't.
 */
export function healthResponse(page: HealthPage = {}): HttpResponse {
  const healthy = page.healthy ?? true
  const time = page.milliseconds === undefined ? '' : ` Response rendered in <span class="time">${Math.round(page.milliseconds)} ms</span>.`
  const html =
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    `<title>${escapeHtml(page.appName ?? 'Oriel')}</title>\n<style>${STYLE}</style>\n</head>\n<body>\n<main>\n` +
    `<span class="${healthy ? 'dot' : 'dot down'}" aria-hidden="true"></span>\n` +
    `<div>\n<h1>Application ${healthy ? 'up' : 'experiencing problems'}</h1>\n<p>HTTP request received.${time}</p>\n</div>\n` +
    '</main>\n</body>\n</html>\n'
  return new HttpResponse(html, { status: healthy ? 200 : 500, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

/**
 * The `/up` action: dispatches DiagnosingHealth, then renders the page. A listener's exception is rethrown in debug
 * mode (the error page shows it); otherwise it is reported, and the page answers 500 without its message.
 */
export async function diagnoseHealth(app: Container): Promise<HttpResponse> {
  const started = performance.now()
  const config = app.bound(ConfigRepository) ? app.make(ConfigRepository) : undefined
  let healthy = true
  try {
    if (app.bound(EventDispatcher)) await app.make(EventDispatcher).dispatch(new DiagnosingHealth())
  } catch (error) {
    if (config?.get<unknown>('app.debug', false) === true) throw error
    if (app.bound(ExceptionHandler)) await app.make(ExceptionHandler).report(error)
    healthy = false
  }
  const appName = String(config?.get('app.name', 'Oriel') ?? 'Oriel')
  return healthResponse({ healthy, appName, milliseconds: performance.now() - started })
}
