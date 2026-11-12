import { closestComponent, ownElements, type Commit, type Component } from './component'
import { directiveOf, directivesOf, duration, parseCall, type Directive } from './utils'

const noop = (): void => undefined
const delays = new WeakMap<Element, number>()

/**
 * Applies one o:loading / o:offline directive. Without modifiers the element is shown only while active; `remove`
 * hides it while active; `class="a b"` adds classes (`class-remove` removes them); `attr="disabled"` sets an attribute.
 */
function toggle(el: HTMLElement, directive: Directive, active: boolean, initial: boolean): void {
  const { modifiers, value } = directive
  if (modifiers.includes('class')) {
    if (initial) return
    const classes = value.split(/\s+/).filter((name) => name !== '')
    if (active !== modifiers.includes('remove')) el.classList.add(...classes)
    else el.classList.remove(...classes)
  } else if (modifiers.includes('attr')) {
    if (initial) return
    if (active) el.setAttribute(value, '')
    else el.removeAttribute(value)
  } else el.style.display = active !== modifiers.includes('remove') ? '' : 'none'
}

/** Whether a commit concerns an element's o:target (method names or model properties, comma separated). */
function targets(el: Element, commit: Commit | undefined): boolean {
  const target = directiveOf(el, 'target')
  if (target === undefined || commit === undefined) return true
  return target.value.split(',').some((entry) => {
    const name = parseCall(entry.trim()).method
    return commit.calls.some((call) => call.method === name) || Object.keys(commit.updates).some((path) => path === name || path.startsWith(`${name}.`))
  })
}

/**
 * o:loading: turns a component's loading elements on while its request runs (and to their idle state at start). An
 * upload's stay on while it runs, whatever request ends (a re-render's initial pass turns them on again). The end of an
 * upload (its `commit` given) turns off only its own, and the untargeted ones when no request is in flight.
 */
export function setLoading(component: Component, active: boolean, commit?: Commit, initial = false): void {
  for (const el of ownElements(component)) {
    const loading = directivesOf(el).filter((directive) => directive.name === 'loading')
    if (loading.length === 0 || (active && !targets(el, commit))) continue
    const uploading = [...component.uploads].some((name) => targets(el, { component, updates: { [name]: true }, calls: [] }))
    if (!active && uploading && !initial) continue
    if (!active && commit !== undefined && (!targets(el, commit) || (component.inFlight && directiveOf(el, 'target') === undefined))) continue
    window.clearTimeout(delays.get(el))
    const on = active || uploading
    const apply = () => {
      for (const directive of loading) toggle(el as HTMLElement, directive, on, initial && !on)
    }
    const delay = loading.find((directive) => directive.modifiers.includes('delay'))
    if (active && delay !== undefined) delays.set(el, window.setTimeout(apply, duration(delay.modifiers, 200)))
    else apply()
  }
}

/** o:offline: elements shown (or changed) while the browser is offline. */
export function setOffline(root: Element, offline: boolean): void {
  for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
    for (const directive of directivesOf(el)) if (directive.name === 'offline') toggle(el as HTMLElement, directive, offline, false)
  }
}

const isToggle = (el: Element) => el.tagName === 'SELECT' || ['checkbox', 'radio'].includes((el as HTMLInputElement).type)
/** A file input: its value is the browser's to set (o:model uploads its files instead, see uploads.ts). */
export const isFileInput = (el: Element) => el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'file'

/** The value an o:model element holds (checkbox groups bound to arrays add or remove their value). */
export function modelValue(el: Element, current: unknown): unknown {
  const input = el as HTMLInputElement
  if (el.tagName === 'INPUT' && input.type === 'checkbox') {
    if (!Array.isArray(current)) return input.checked
    const others = current.filter((item) => item !== input.value)
    return input.checked ? [...others, input.value] : others
  }
  if (el.tagName === 'INPUT' && input.type === 'radio') return input.checked ? input.value : current
  if (el.tagName === 'SELECT' && (el as HTMLSelectElement).multiple) return Array.from((el as HTMLSelectElement).selectedOptions).map((option) => option.value)
  return input.value
}

/** Puts a data value into an o:model element (only when it differs, so the caret doesn't jump). */
export function setModelValue(el: Element, value: unknown): void {
  const input = el as HTMLInputElement
  // A file input is only ever emptied: when its property is (after a save and reset()).
  if (isFileInput(el)) {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) input.value = ''
  } else if (el.tagName === 'INPUT' && input.type === 'checkbox') input.checked = Array.isArray(value) ? value.includes(input.value) : Boolean(value)
  else if (el.tagName === 'INPUT' && input.type === 'radio') input.checked = input.value === String(value)
  else if (el.tagName === 'SELECT' && (el as HTMLSelectElement).multiple) {
    for (const option of Array.from((el as HTMLSelectElement).options)) option.selected = Array.isArray(value) && value.includes(option.value)
  } else {
    const text = value === null || value === undefined ? '' : String(value)
    if (input.value !== text) input.value = text
  }
}

/** Every o:model element of a component shows the component's data (a file input being uploaded keeps its files). */
export function syncModels(component: Component): void {
  for (const el of ownElements(component)) {
    const model = directiveOf(el, 'model')
    if (model !== undefined && !(isFileInput(el) && component.uploads.has(model.value))) setModelValue(el, component.get(model.value))
  }
}

const debounces = new WeakMap<Element, number>()

/**
 * input/change/focusout on an o:model element. Deferred by default (sent with the next request); `live` sends after
 * 150 ms of quiet (`debounce-<n>ms` to change it), `blur`/`change` (`lazy`) send on that event.
 */
export function onModel(event: Event): void {
  const el = event.target as Element | null
  if (el === null || typeof el.getAttribute !== 'function') return
  const model = directiveOf(el, 'model')
  const component = model === undefined || isFileInput(el) ? undefined : closestComponent(el)
  if (model === undefined || component === undefined) return
  const { modifiers } = model
  const trigger = modifiers.includes('blur') ? 'focusout' : modifiers.includes('change') || modifiers.includes('lazy') || isToggle(el) ? 'change' : 'input'
  if (event.type !== trigger) return
  let value = modelValue(el, component.get(model.value))
  if (modifiers.includes('number') && value !== '') value = Number(value)
  void component.set(model.value, value)
  if (!modifiers.some((modifier) => ['live', 'blur', 'change', 'lazy', 'debounce'].includes(modifier))) return
  window.clearTimeout(debounces.get(el))
  debounces.set(el, window.setTimeout(() => void component.commit().catch(noop), duration(modifiers, trigger === 'input' ? 150 : 0)))
}

const polls = new WeakMap<Element, () => void>()

/** o:poll(-<n>s|ms)(-keep-alive)(-visible)="method": calls the method (or $refresh) every 2.5 s by default. */
export function startPolls(component: Component): void {
  for (const el of ownElements(component)) {
    const poll = directiveOf(el, 'poll')
    if (poll === undefined || polls.has(el)) continue
    const { method, params } = poll.value.trim() === '' ? { method: '$refresh', params: [] } : parseCall(poll.value)
    let visible = true
    let observer: IntersectionObserver | undefined
    if (poll.modifiers.includes('visible') && window.IntersectionObserver !== undefined) {
      visible = false
      observer = new window.IntersectionObserver((entries) => void (visible = entries.some((entry) => entry.isIntersecting)))
      observer.observe(el)
    }
    const stop = () => {
      window.clearInterval(timer)
      observer?.disconnect()
      polls.delete(el)
    }
    const timer = window.setInterval(() => {
      if (!el.isConnected) return stop()
      if (!visible || (document.hidden && !poll.modifiers.includes('keep'))) return
      // A 401 the page didn't reload for (a public page, its component needing a user) stops the poll.
      void component.call(method, params).catch((error: unknown) => {
        const failure = error as { status?: unknown; reloading?: unknown }
        if (failure.status === 401 && failure.reloading === false) stop()
      })
    }, duration(poll.modifiers, 2500))
    polls.set(el, stop)
    component.cleanups.push(stop)
  }
}
