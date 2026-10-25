import type { IdeInfo } from './info'

/**
 * What the extension knows about one app: the last `ide:info` that worked, and how the latest run went. `ready`: it
 * worked; `stale`: the latest failed (the app doesn't boot mid-edit), the last good information stays in use;
 * `failed`: nothing has worked yet; `idle`: nothing has run.
 */
export interface ProjectState {
  info: IdeInfo | undefined
  status: 'idle' | 'ready' | 'stale' | 'failed'
  error: string | undefined
}

export const initialState: ProjectState = { info: undefined, status: 'idle', error: undefined }

export function nextState(previous: ProjectState, result: { ok: true; info: IdeInfo } | { ok: false; error: string }): ProjectState {
  if (result.ok) return { info: result.info, status: 'ready', error: undefined }
  return previous.info ? { info: previous.info, status: 'stale', error: result.error } : { info: undefined, status: 'failed', error: result.error }
}
