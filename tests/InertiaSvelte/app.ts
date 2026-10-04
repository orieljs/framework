import type { ResolvedComponent } from '@orieljs/inertia-svelte'
import * as Deferred from './pages/Deferred.svelte'
import * as Form from './pages/Form.svelte'
import * as Home from './pages/Home.svelte'
import * as Other from './pages/Other.svelte'

const pages: Record<string, unknown> = {
  'Conformance/Home': Home,
  'Conformance/Other': Other,
  'Conformance/Deferred': Deferred,
  'Conformance/Form': Form,
}

/**
 * Resolves a conformance fixture page to its module ({ default: Component }), as an app's resolve() does with
 * import.meta.glob('./pages/**\/*.svelte', { eager: true }). ResolvedComponent types the component as taking no
 * props, so a page with required props needs the cast, like a glob result does.
 */
export const resolvePage = (name: string): ResolvedComponent => pages[name] as ResolvedComponent
