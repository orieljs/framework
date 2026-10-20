import { LiveManager, type Class, type Htmlable } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import type { Component } from './Component'
import { Testable } from './Testable'

/** Props of `<Live component={Counter} count={3} o:key="c1" />`: the rest become mount params. */
export interface LiveProps {
  component: Class<Component> | string
  /** Identifies a child inside its parent across re-renders (Livewire's :key / wire:key). */
  'o:key'?: string | number
  /**
   * Renders the placeholder and mounts the component once it scrolls into view (`'on-load'`: once the page starts);
   * `false` mounts a `static lazy` component at once.
   */
  lazy?: boolean | 'on-load'
  [param: string]: unknown
}

/** Blade's @livewire('counter', ['count' => 3], key('c1')): the component's first render, as trusted HTML. */
export async function live(component: Class<Component> | string, params: Record<string, unknown> = {}, key?: string | number): Promise<Htmlable> {
  const html = await inject(LiveManager).mount(component, params, key === undefined ? undefined : String(key))
  return { toHtml: () => html }
}

/** `<Live component={Counter} />` in any view or component. */
function LiveComponent({ component, 'o:key': key, children: _children, ...params }: LiveProps): Promise<Htmlable> {
  return live(component, params, key)
}

/** The `<Live />` element, and the Live facade: Live.component(name, Class), Live.test(Component). */
export const Live = Object.assign(LiveComponent, {
  /** Registers a component under a name (components in app/Live are registered at boot). */
  component(name: string, component: Class<Component>): void {
    inject(LiveManager).register(component, name)
  },
  /** Livewire::test(): mounts `component` for assertions. */
  test<C extends Component>(component: Class<C> | string, params: Record<string, unknown> = {}): Promise<Testable<C>> {
    return Testable.create(component, params)
  },
})
