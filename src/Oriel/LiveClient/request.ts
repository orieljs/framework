import { announceAgain, announcements } from './announce'
import { scheduler, type Commit, type Component, type Effects } from './component'
import { dispatchFrom } from './events'
import { setLoading, syncModels } from './features'
import { initialize } from './lifecycle'
import { morph } from './morph'
import { navigateOrLoad } from './navigate'

/** RequirePassword's 423 message: only that 423 reloads the page, into the password confirmation. */
const PASSWORD_CONFIRMATION_REQUIRED = 'Password confirmation required.'

/** Whether a 423 is password.confirm's: its JSON message is RequirePassword's. A body that isn't JSON isn't. */
async function isPasswordConfirmation(response: Response): Promise<boolean> {
  try {
    return ((await response.clone().json()) as { message?: unknown }).message === PASSWORD_CONFIRMATION_REQUIRED
  } catch {
    return false
  }
}

/** A Live request the server refused: its status, and whether the page is reloading for it. */
export class LiveRequestError extends Error {
  constructor(
    readonly status: number,
    readonly reloading = false,
  ) {
    super(`Live request failed with status ${status}.`)
  }
}

const SIGN_IN_RELOAD = 'oriel:live:401-reload'

/** A Live request succeeded: the next 401 may reload again. */
function forgetSignInReload(): void {
  try {
    window.sessionStorage.removeItem(SIGN_IN_RELOAD)
  } catch {
    // No session storage: nothing was kept.
  }
}

/**
 * Reloads the page for a 401, once: a page that loads without signing anyone in (a public page whose component needs a
 * user) answers 401 again, and is then left as it is instead of reloading in a loop. The mark lasts until a Live request
 * succeeds (or ten minutes), so a poll however slow can't start the loop again. Says whether it reloads.
 */
function reloadForSignIn(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(SIGN_IN_RELOAD) ?? 0)
    if (Date.now() - last < 600_000) return false
    window.sessionStorage.setItem(SIGN_IN_RELOAD, String(Date.now()))
  } catch {
    // No session storage (a privacy mode): reload, as before.
  }
  window.location.reload()
  return true
}

/** Where updates are POSTed, and where a page without a session gets one (Live.start() options change them). */
export const config = { updateUri: '/oriel/live/update', sessionUri: '/oriel/live/session' }

let session: Promise<void> | undefined

/**
 * A page cached without a session (at a CDN) set no XSRF-TOKEN cookie, so its first update would be refused: one GET
 * to the session route first sets it, shared by every component, once per page. A failure is let through: the update
 * goes out, and the server's answer (419, "page expired") decides.
 */
function ensureSession(): Promise<void> {
  return (session ??= window
    .fetch(config.sessionUri, { credentials: 'same-origin', headers: { 'X-Oriel-Live': 'true' } })
    .then(() => undefined)
    .catch(() => undefined))
}

/** Forgets the session request: Live.stop() tears the page's runtime down. */
export function forgetSession(): void {
  session = undefined
}

const waiting = new Set<Component>()
let scheduled = false
let active = 0
const idle: Array<() => void> = []

function settle(): void {
  if (!scheduled && active === 0 && waiting.size === 0) for (const resolve of idle.splice(0)) resolve()
}

/** Counts `work` (an upload) as running until it settles, so settled() waits for it too. */
export async function track<T>(work: Promise<T>): Promise<T> {
  active++
  try {
    return await work
  } finally {
    active--
    settle()
  }
}

/** Resolves once no request (or upload) is queued or running. */
export function settled(): Promise<void> {
  return new Promise((resolve) => {
    idle.push(resolve)
    settle()
  })
}

/**
 * Everything queued in one tick goes out in one request, except an isolated component's (a lazy load), which goes in
 * its own; a component with a request in flight waits for it.
 */
scheduler.schedule = (component) => {
  waiting.add(component)
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => void flush())
}

async function flush(): Promise<void> {
  scheduled = false
  const batch = [...waiting].filter((component) => !component.inFlight)
  for (const component of batch) waiting.delete(component)
  const commits = batch.filter((component) => component.hasWork()).map((component) => component.take())
  const shared = commits.filter(({ component }) => !component.isolate)
  const requests = [...(shared.length > 0 ? [shared] : []), ...commits.filter(({ component }) => component.isolate).map((commit) => [commit])]
  await Promise.all(requests.map((group) => send(group)))
  settle()
}

/** The XSRF-TOKEN cookie VerifyCsrfToken sets on every response (sent back as X-XSRF-TOKEN). */
export function xsrfToken(): string | undefined {
  const match = /(?:^|;\s*)XSRF-TOKEN=([^;]*)/.exec(document.cookie)
  return match === null ? undefined : decodeURIComponent(match[1]!)
}

async function send(commits: Commit[]): Promise<void> {
  active++
  for (const commit of commits) {
    commit.component.inFlight = true
    setLoading(commit.component, true, commit)
  }
  let applied = 0
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Oriel-Live': 'true',
      'X-Requested-With': 'XMLHttpRequest',
    }
    if (xsrfToken() === undefined) await ensureSession()
    const token = xsrfToken()
    if (token !== undefined) headers['X-XSRF-TOKEN'] = token
    const body = {
      components: commits.map(({ component, updates, calls }) => ({
        snapshot: component.snapshotJson,
        updates,
        calls: calls.map(({ method, params }) => ({ method, params })),
      })),
    }
    const response = await window.fetch(config.updateUri, { method: 'POST', headers, body: JSON.stringify(body) })
    // The page route's middleware answered with a redirect (a guest page once signed in): go where it points.
    if (response.redirected) {
      window.location.href = response.url
      throw new Error('Live request was redirected.')
    }
    if (!response.ok) {
      // Signed out (in another tab, or the session expired), or the password confirmation ran out (password.confirm's
      // 423): reloading lets the page's middleware send the browser to log in, or to confirm the password. Any other 423
      // is the app's own, and fails the request like other refusals.
      const confirmation = response.status === 423 && (await isPasswordConfirmation(response))
      const reloading = (response.status === 401 || confirmation) && reloadForSignIn()
      if (response.status === 419 && window.confirm('This page has expired.\nWould you like to refresh the page?')) window.location.reload()
      window.dispatchEvent(new window.CustomEvent('live:request-failed', { detail: { status: response.status } }))
      throw new LiveRequestError(response.status, reloading)
    }
    forgetSignInReload()
    const { components } = (await response.json()) as { components: Array<{ snapshot: string; effects: Effects }> }
    for (const [index, commit] of commits.entries()) {
      commit.component.inFlight = false
      apply(commit, components[index]!.snapshot, components[index]!.effects)
      applied++
    }
  } catch (error) {
    // Commits the server's answer wasn't applied for: their updates go out again with the next request, their calls reject.
    for (const commit of commits.slice(applied)) {
      commit.component.restore(commit.updates)
      for (const call of commit.calls) call.reject(error)
    }
  } finally {
    for (const { component } of commits) {
      component.inFlight = false
      setLoading(component, false, undefined)
    }
    active--
    if (waiting.size > 0 && !scheduled) {
      scheduled = true
      queueMicrotask(() => void flush())
    }
  }
}

/** Applies one component's response: snapshot, morph (and o:announce), models, return values, events, redirect. */
function apply(commit: Commit, snapshot: string, effects: Effects): void {
  const { component } = commit
  component.receive(snapshot)
  if (effects.html !== undefined) {
    const before = announcements(component)
    morph(component, effects.html)
    initialize(component.el)
    announceAgain(component, before, commit)
  }
  syncModels(component)
  for (const [index, call] of commit.calls.entries()) call.resolve(effects.returns?.[index])
  for (const event of effects.dispatches ?? []) dispatchFrom(component, event)
  if (effects.redirect !== undefined) {
    if (effects.redirectUsingNavigate === true) navigateOrLoad(effects.redirect)
    else window.location.href = effects.redirect
  }
}
