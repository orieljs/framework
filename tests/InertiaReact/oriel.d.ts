// What `oriel inertia:types` and `oriel route:types` would generate for the conformance app
// (tests/InertiaClient/conformance/app): its pages, shared props and named routes.
import type { RouteParameter } from '@orieljs/inertia-client'

declare module '@orieljs/inertia-client' {
  interface Pages {
    'Conformance/Home': { counter: number; stable: string }
    'Conformance/Other': { title: string }
    'Conformance/Deferred': { slow?: string }
    'Conformance/Form': Record<never, never>
  }
  interface SharedPropsRegistry {
    shared: { auth: { user: { name: string } } }
  }
  interface RouteList {
    'home': Record<never, never>
    'other': Record<never, never>
    'deferred': Record<never, never>
    'form': Record<never, never>
    'form.store': Record<never, never>
    'items.update': { item: RouteParameter }
  }
}
