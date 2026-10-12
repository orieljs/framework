import { ownElements, type Commit, type Component } from './component'

/** How long a message is out before it comes back (Angular CDK's LiveAnnouncer waits 100 ms the same way). */
export const ANNOUNCE_DELAY = 100
const SELECTOR = '[o\\:announce]'
/** Messages taken out of their region, and the timers that put them back. */
const out = new WeakMap<Element, { nodes: Node[]; timer: number }>()

/** Puts a message back now (when its timer fires, or before the next morph compares the region). */
function putBack(el: Element): void {
  const taken = out.get(el)
  if (taken === undefined) return
  out.delete(el)
  window.clearTimeout(taken.timer)
  if (el.childNodes.length === 0) el.append(...taken.nodes)
}

/** The text of each of a component's o:announce regions, read before its new HTML is morphed in. */
export function announcements(component: Component): Map<Element, string> {
  const texts = new Map<Element, string>()
  for (const el of ownElements(component, SELECTOR)) {
    putBack(el)
    texts.set(el, el.textContent ?? '')
  }
  return texts
}

/** Whether a commit ran an action: not only o:model syncs and refreshes ($refresh) or events (__dispatch). */
const acted = (commit: Commit) => commit.calls.some(({ method }) => method !== '$refresh' && method !== '__dispatch')

/**
 * o:announce on a status region (`role="status"`, `aria-live`): when an action leaves it showing the same message, the
 * morph changes nothing and screen readers stay silent, so the message is taken out and put back a moment later. A new
 * message needs nothing: the morph changes the region and it is announced.
 */
export function announceAgain(component: Component, before: Map<Element, string>, commit: Commit): void {
  if (!acted(commit)) return
  for (const el of ownElements(component, SELECTOR)) {
    const text = el.textContent ?? ''
    if (text.trim() === '' || before.get(el) !== text) continue
    const nodes = Array.from(el.childNodes)
    el.replaceChildren()
    out.set(el, { nodes, timer: window.setTimeout(() => putBack(el), ANNOUNCE_DELAY) })
  }
}
