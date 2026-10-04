import type { Component } from 'vue'
import Deferred from './pages/Deferred.vue'
import Form from './pages/Form.vue'
import Home from './pages/Home.vue'
import Other from './pages/Other.vue'

/** The conformance fixture pages (the data-testid contract in ../InertiaClient/conformance/suite.ts). */
export const pages: Record<string, Component> = {
  'Conformance/Home': Home,
  'Conformance/Other': Other,
  'Conformance/Deferred': Deferred,
  'Conformance/Form': Form,
}
