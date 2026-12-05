import { closestComponent, Component, components } from './component'
import { confirmAction } from './confirm'
import { dispatch, listen } from './events'
import { setLoading, setOffline, startPolls, syncModels } from './features'
import { startLazy } from './lazy'
import { directivesOf, parseCall, type Directive } from './utils'

const noop = (): void => undefined
/** Directives that are not DOM events. */
const RESERVED = new Set(['id', 'snapshot', 'effects', 'model', 'loading', 'target', 'poll', 'navigate', 'offline', 'key', 'confirm', 'announce', 'lazy'])
/** Events that don't bubble: listened for in the capture phase. */
const CAPTURED = new Set([
  'blur', 'focus', 'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave', 'load', 'scroll', 'scrollend',
  'play', 'pause', 'playing', 'ended', 'timeupdate', 'volumechange', 'ratechange', 'durationchange', 'loadstart',
  'loadeddata', 'loadedmetadata', 'canplay', 'canplaythrough', 'seeking', 'seeked', 'waiting', 'stalled', 'suspend',
  'emptied', 'progress', 'abort', 'error', 'resize', 'toggle', 'beforetoggle', 'close', 'cancel', 'cuechange', 'invalid',
])
/**
 * Modifiers that aren't key names (Livewire's). Listening is delegated (one listener per event type on document, and on
 * window for `-window`), so `passive` and `capture` are accepted but change nothing.
 */
const BEHAVIOUR = new Set(['prevent', 'stop', 'self', 'once', 'window', 'document', 'passive', 'capture'])
const bound = new Set<string>()
const boundOnWindow = new Set<string>()
/** Elements with a `-window` or `-document` directive: they hear events of that type from anywhere on the page. */
const pageWide = new Set<Element>()
/** The `-once` directives that have run, per element. */
const used = new WeakMap<Element, Set<string>>()
/** Events a `-stop` directive stopped before they reached the window. */
const stopped = new WeakSet<Event>()

const isPageWide = ({ modifiers }: Directive) => modifiers.includes('window') || modifiers.includes('document')

/** Runs an action expression: `save`, `add(1)`, `$set('title', 'x')`, `$toggle('open')`, `$refresh`, `$dispatch('saved')`. */
export function run(component: Component, expression: string): void {
  const { method, params } = parseCall(expression)
  if (method === '$dispatch') dispatch(String(params[0]), (params[1] ?? {}) as Record<string, unknown>)
  else if (method === '$commit') void component.commit().catch(noop)
  else void component.call(method, params).catch(noop)
}

const keyName = (event: Event) => ((event as KeyboardEvent).key ?? '').toLowerCase().replace(/^arrow/, '').replace(/^ $/, 'space').replace(/^esc$/, 'escape')

/**
 * Runs `el`'s directive for `event` unless its modifiers rule the event out ('ignored'). Its o:confirm is asked last,
 * after `-prevent` (so a form never submits natively): a refusal stops the event ('refused'). Live listens once on
 * `document`, so that stops Live's own walk (the ancestors' actions and the `-document` and `-window` ones) and later
 * document and window listeners; for a bubbling event, listeners on elements below the document have already run.
 * A `-once` directive is used up when its action runs: a dismissed o:confirm asks again on the next event.
 */
function handle(el: Element, directive: Directive, event: Event): 'handled' | 'ignored' | 'refused' {
  const { modifiers } = directive
  if (modifiers.includes('self') && event.target !== el) return 'ignored'
  const keys = modifiers.filter((modifier) => !BEHAVIOUR.has(modifier) && !/^\d/.test(modifier))
  if (keys.length > 0 && 'key' in event && !keys.includes(keyName(event))) return 'ignored'
  const once = modifiers.includes('once') ? [directive.name, ...modifiers].join('.') : undefined
  const usedUp = once !== undefined && used.get(el)?.has(once) === true
  // A submission the directive is for is always prevented, even once its -once has run: else the browser would submit
  // its form natively. One that -self rules out (a form inside the element) is left alone, and so, once a page-wide
  // (-window, -document) -once has run, is every form outside the directive's element (its own form stays prevented).
  const releasedByPageWideOnce = usedUp && isPageWide(directive) && !(event.target instanceof Node && el.contains(event.target))
  if (event.type === 'submit' && !releasedByPageWideOnce) event.preventDefault()
  if (usedUp) return 'ignored'
  if (modifiers.includes('prevent')) event.preventDefault()
  const confirmation = confirmAction(el)
  if (confirmation === 'refuse') {
    stopped.add(event)
    event.stopImmediatePropagation()
    return 'refused'
  }
  if (once !== undefined && confirmation === 'run') {
    let ran = used.get(el)
    if (ran === undefined) used.set(el, (ran = new Set()))
    ran.add(once)
  }
  const component = closestComponent(el)
  if (component !== undefined && confirmation === 'run') run(component, directive.value)
  return 'handled'
}

/** The `-window` or `-document` directives for `event`, wherever their element is. */
function handlePageWide(event: Event, scope: 'window' | 'document'): void {
  if (stopped.has(event)) return
  for (const el of pageWide) {
    if (!el.isConnected) {
      pageWide.delete(el)
      continue
    }
    for (const directive of directivesOf(el)) {
      if (directive.name === event.type && directive.modifiers.includes(scope) && handle(el, directive, event) === 'refused') return
    }
  }
}

/**
 * o:<event> directives (o:click, o:submit, o:keydown-enter, …): one delegated listener per event type. The target and
 * its ancestors run theirs first; a `-stop` one, or one whose o:confirm is refused, keeps the event from the rest,
 * `-document` and `-window` included.
 */
function onEvent(event: Event): void {
  for (let el = event.target as Element | null; el !== null && typeof el.getAttribute === 'function'; el = el.parentElement) {
    for (const directive of directivesOf(el)) {
      if (directive.name !== event.type || isPageWide(directive)) continue
      const outcome = handle(el, directive, event)
      if (outcome === 'refused') return
      if (outcome === 'handled' && directive.modifiers.includes('stop')) {
        stopped.add(event)
        return
      }
    }
  }
  // Events dispatched at the document, or bubbling to it (this listener catches some in the capture phase).
  if (event.bubbles || event.target === document) handlePageWide(event, 'document')
}

const onWindowEvent = (event: Event) => handlePageWide(event, 'window')

/** Starts listening for an event type used by some o: directive (on window too for a `-window` one). */
export function bind(type: string, onWindow = false): void {
  if (!bound.has(type)) {
    bound.add(type)
    document.addEventListener(type, onEvent, CAPTURED.has(type))
  }
  if (onWindow && !boundOnWindow.has(type)) {
    boundOnWindow.add(type)
    window.addEventListener(type, onWindowEvent)
  }
}

export function unbindAll(): void {
  for (const type of bound) document.removeEventListener(type, onEvent, CAPTURED.has(type))
  for (const type of boundOnWindow) window.removeEventListener(type, onWindowEvent)
  bound.clear()
  boundOnWindow.clear()
  pageWide.clear()
}

/** Destroys components whose element left the page (morphed away or navigated from). */
export function cleanup(): void {
  for (const [id, component] of components) {
    if (component.el.isConnected) continue
    component.destroy()
    components.delete(id)
  }
}

/**
 * Starts every component under `root` that isn't running yet (a lazy one loads when it shows), binds the event types
 * its directives use, and puts loading, poll, model and offline elements in their initial state.
 */
export function initialize(root: Element): void {
  for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
    for (const directive of directivesOf(el)) {
      if (RESERVED.has(directive.name)) continue
      bind(directive.name, directive.modifiers.includes('window'))
      if (isPageWide(directive)) pageWide.add(el)
    }
    if (!el.hasAttribute('o:snapshot')) continue
    const id = el.getAttribute('o:id') ?? ''
    const existing = components.get(id)
    if (existing !== undefined) {
      existing.el = el
      continue
    }
    const component = new Component(el)
    components.set(component.id, component)
    listen(component)
    startLazy(component)
  }
  for (const component of components.values()) {
    if (!root.contains(component.el) && !component.el.contains(root)) continue
    setLoading(component, false, undefined, true)
    startPolls(component)
    syncModels(component)
  }
  setOffline(root, window.navigator.onLine === false)
  cleanup()
}
