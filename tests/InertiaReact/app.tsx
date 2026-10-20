// The app under test, imported fresh for every mount: @inertiajs/react initializes the router once per module instance.
import type { ResolvedComponent } from '@orieljs/inertia-react'
import Deferred from './pages/Deferred'
import Form from './pages/Form'
import Home from './pages/Home'
import Other from './pages/Other'
import Precognition from './pages/Precognition'

export { createInertiaApp } from '@orieljs/inertia-react'

export const pages: Record<string, ResolvedComponent> = {
  'Conformance/Home': Home,
  'Conformance/Other': Other,
  'Conformance/Deferred': Deferred,
  'Conformance/Form': Form,
  'Conformance/Precognition': Precognition,
}
