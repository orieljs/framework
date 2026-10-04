import { token, type Class } from './Container'
import type { HttpRequest } from './Http'

export interface LiveSnapshot {
  data: Record<string, unknown>
  memo: {
    id: string
    /** ClassRegistry name of the component. */
    name: string
    path: string
    method: string
    children: Record<string, [tag: string, id: string]>
    errors: Record<string, string[]>
  }
  /** HMAC-SHA256 of JSON(data + memo), keyed by APP_KEY. */
  checksum: string
}

export interface LiveEffects {
  html?: string
  /** Browser events from this.dispatch(); `self` keeps one on this component, `to` sends it to one component name. */
  dispatches?: Array<{ name: string; params: Record<string, unknown>; self?: true; to?: string }>
  /** Events this component listens to (@On, static listeners); sent with the first render. */
  listeners?: string[]
  redirect?: string
  /** Follow `redirect` with o:navigate instead of a full page load. */
  redirectUsingNavigate?: true
  returns?: unknown[]
}

export interface LiveUpdateRequest {
  components: Array<{
    /** JSON-encoded LiveSnapshot. */
    snapshot: string
    updates: Record<string, unknown>
    calls: Array<{ method: string; params: unknown[] }>
  }>
}

export interface LiveUpdateResponse {
  components: Array<{ snapshot: string; effects: LiveEffects }>
}

export interface LiveManager {
  register(component: Class<unknown>, name?: string): void
  /** Server-renders the first HTML (snapshot embedded). `key` identifies a child inside its parent (o:key). */
  mount(component: string | Class<unknown>, params?: Record<string, unknown>, key?: string): Promise<string>
  /** Checks checksums and CSRF, then applies updates and calls, re-renders and returns new snapshots. */
  update(request: LiveUpdateRequest): Promise<LiveUpdateResponse>
  /**
   * A full-page component (Route.get('/counter', Counter)): mounts `component` (a component instance) with the current route's parameters and
   * returns the response, its layout view or a redirect.
   */
  page(component: object): Promise<unknown>
  isLiveRequest(request: HttpRequest): boolean
}
export const LiveManager = token<LiveManager>('Live.Manager')
