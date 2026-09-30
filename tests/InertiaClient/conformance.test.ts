import { runConformance } from './conformance/suite'
import { vanillaAdapter } from './conformance/vanilla'

// The reference run of the shared adapter suite. Each adapter package adds a file like this with its own adapter.
runConformance(vanillaAdapter)
