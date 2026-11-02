import { components, type Component } from './component'
import { dispatch, dispatchTo, on } from './events'
import { onModel, setOffline } from './features'
import { bind, initialize, unbindAll } from './lifecycle'
import { navigate, onNavigateEvent, onPopState } from './navigate'
import { config, forgetSession, settled } from './request'
import { onFileInput } from './uploads'

export type { Component, Effects, Snapshot, UploadCallbacks } from './component'

const onOffline = () => setOffline(document.body, true)
const onOnline = () => setOffline(document.body, false)
const NAVIGATION = ['click', 'mousedown', 'mouseover'] as const
const MODEL = ['input', 'change', 'focusout'] as const
const FILES = ['change', 'click'] as const
let started = false

/** The Live client runtime: `import { Live } from '@orieljs/live-client'; Live.start()`. */
export const Live = {
  /** Starts every component on the page and listens for directives. Also sets window.Live. */
  start(options: { updateUri?: string; sessionUri?: string } = {}): void {
    if (started) return
    // Another copy of the client already runs the page (a new build's, which o:navigate loaded after a deploy): one
    // runtime only, or every action would be sent twice.
    const running = (window as unknown as { Live?: unknown }).Live
    if (running !== undefined && running !== Live) return
    started = true
    if (options.updateUri !== undefined) config.updateUri = options.updateUri
    if (options.sessionUri !== undefined) config.sessionUri = options.sessionUri
    ;(window as unknown as { Live: typeof Live }).Live = Live
    for (const type of NAVIGATION) document.addEventListener(type, onNavigateEvent)
    for (const type of MODEL) document.addEventListener(type, onModel)
    for (const type of FILES) document.addEventListener(type, onFileInput)
    bind('submit')
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    window.addEventListener('popstate', onPopState)
    window.dispatchEvent(new window.CustomEvent('live:init'))
    initialize(document.body)
    window.dispatchEvent(new window.CustomEvent('live:initialized'))
  },

  /** Stops listening and destroys every component (tests, or before handing the page to something else). */
  stop(): void {
    started = false
    forgetSession()
    for (const type of NAVIGATION) document.removeEventListener(type, onNavigateEvent)
    for (const type of MODEL) document.removeEventListener(type, onModel)
    for (const type of FILES) document.removeEventListener(type, onFileInput)
    unbindAll()
    window.removeEventListener('offline', onOffline)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('popstate', onPopState)
    for (const component of components.values()) component.destroy()
    components.clear()
  },

  /** A component by its o:id: get(), set(), call(), commit(). */
  find(id: string): Component | undefined {
    return components.get(id)
  },

  first(): Component | undefined {
    return components.values().next().value
  },

  all(): Component[] {
    return [...components.values()]
  },

  getByName(name: string): Component[] {
    return [...components.values()].filter((component) => component.name === name)
  },

  dispatch,
  dispatchTo,
  on,
  navigate,
  /** Resolves once no request or upload is queued or running. */
  settled,
}
