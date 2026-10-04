// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { runConformance } from '../InertiaClient/conformance/suite'
import { mountApp, unmountApp } from './harness'

runConformance({ name: 'react (@orieljs/inertia-react)', mount: mountApp, unmount: unmountApp })
