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
  dispatches?: Array<{ name: string; params: unknown[] }>
  redirect?: string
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
  /** Server-renders the first HTML (snapshot embedded). */
  mount(component: string | Class<unknown>, params?: Record<string, unknown>): Promise<string>
  /** Checks checksums and CSRF, then applies updates and calls, re-renders and returns new snapshots. */
  update(request: LiveUpdateRequest): Promise<LiveUpdateResponse>
  isLiveRequest(request: HttpRequest): boolean
}
export const LiveManager = token<LiveManager>('Live.Manager')
