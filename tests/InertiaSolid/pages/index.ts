import type { PageModule } from '@orieljs/inertia-solid'
import Deferred from './Deferred'
import Form from './Form'
import Home from './Home'
import Other from './Other'

/** The conformance fixture pages, by the names the conformance server renders. */
export const pages: Record<string, PageModule> = {
  'Conformance/Home': Home,
  'Conformance/Other': Other,
  'Conformance/Deferred': Deferred,
  'Conformance/Form': Form,
}
