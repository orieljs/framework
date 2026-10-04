// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { runConformance } from '../InertiaClient/conformance/suite'
import { pages } from './app'
import { mountApp, unmountApp } from './mount'

runConformance({
  name: 'vue (@orieljs/inertia-vue)',
  mount: () => mountApp(pages),
  unmount: async () => unmountApp(),
})
