// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { runConformance } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'
import { pages } from './pages'

let unmount: (() => void) | undefined

runConformance({
  name: 'solid (@orieljs/inertia-solid)',
  async mount() {
    unmount = await mountApp(pages)
  },
  async unmount() {
    unmount?.()
    unmount = undefined
  },
})
