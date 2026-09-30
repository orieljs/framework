/**
 * The few browser globals this package reads, typed structurally so the package compiles both against the DOM
 * lib (its own build) and without it (the monorepo's Node program). Nothing here exists during SSR.
 */
interface BrowserLocation {
  readonly origin: string
  readonly pathname: string
  readonly search: string
  readonly href: string
}

export function browserLocation(): BrowserLocation | undefined {
  return (globalThis as { location?: BrowserLocation }).location
}
