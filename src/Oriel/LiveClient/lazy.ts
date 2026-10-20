import { scheduler, type Component } from './component'
import { directiveOf } from './utils'

const noop = (): void => undefined

/**
 * A lazy component's placeholder (`o:lazy`, or `o:lazy-on-load`): it calls `__lazyLoad` with the signed mount params
 * once it scrolls into view (or at once), in a request of its own so a slow one doesn't hold the others up, and the
 * morph puts the component in its place. Until the load settles it is pending: what was queued on it meanwhile goes
 * out after.
 */
export function startLazy(component: Component): void {
  const lazy = directiveOf(component.el, 'lazy')
  if (lazy === undefined) return
  component.pending = true
  const load = () => {
    component.isolate = true
    void component
      .call('__lazyLoad', [lazy.value])
      .catch(noop)
      .finally(() => {
        component.isolate = component.pending = false
        if (component.hasWork()) scheduler.schedule(component)
      })
  }
  if (lazy.modifiers.join('-') === 'on-load' || window.IntersectionObserver === undefined) return load()
  const observer = new window.IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return
    observer.disconnect()
    load()
  })
  observer.observe(component.el)
  component.cleanups.push(() => observer.disconnect())
}
