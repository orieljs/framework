import morphdom from 'morphdom'
import type { Component } from './component'
import { directiveOf } from './utils'

interface AlpineLike {
  cloneNode?(from: Element, to: Element): void
}

/**
 * Morphs a component's element into the server's new HTML. Nested components are skipped (they update themselves),
 * elements are keyed by o:key, o:id or id (so list items and nested components are matched by identity, not position),
 * o:model elements keep what the user typed (the data is applied afterwards), file inputs keep their files, and Alpine
 * components keep their state (Alpine.cloneNode, as Livewire does) without Live bundling Alpine.
 */
export function morph(component: Component, html: string): void {
  const root = component.el
  const key = (el: Element) => (el.getAttribute('o:key') ?? el.getAttribute('o:id') ?? el.id) || undefined
  const result = morphdom(root, html, {
    getNodeKey: (node) => (node.nodeType === 1 ? key(node as Element) : undefined),
    onBeforeElUpdated(from, to) {
      if (from !== root && from.hasAttribute('o:id')) return false
      if (from.isEqualNode(to)) return false
      // A file input keeps the files it holds: only its attributes change (morphdom would empty it, and its value can't be set).
      if (from.tagName === 'INPUT' && (from as HTMLInputElement).type === 'file' && (to as HTMLInputElement).type === 'file') {
        for (const { name } of Array.from(from.attributes)) if (!to.hasAttribute(name)) from.removeAttribute(name)
        for (const { name, value } of Array.from(to.attributes)) if (from.getAttribute(name) !== value) from.setAttribute(name, value)
        return false
      }
      if (directiveOf(from, 'model') !== undefined) {
        ;(to as HTMLInputElement).value = (from as HTMLInputElement).value
        ;(to as HTMLInputElement).checked = (from as HTMLInputElement).checked
      }
      const alpine = (window as unknown as { Alpine?: AlpineLike }).Alpine
      if ((from as unknown as { _x_dataStack?: unknown })._x_dataStack !== undefined && alpine?.cloneNode !== undefined) alpine.cloneNode(from, to)
      return true
    },
  })
  component.el = result as Element
}
