/**
 * The few browser globals this package reads, typed structurally so the package compiles both against the DOM
 * lib (its own build) and without it (the monorepo's Node program). Nothing here exists during SSR: there the SSR entry
 * @orieljs/vite generates says which page is being rendered.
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

/** Set by the SSR entry @orieljs/vite generates: returns the URL of the page being rendered (per render, async-safe). */
const RENDERING_URL = Symbol.for('oriel:inertia.rendering-url')

/** The path of the page being shown: the browser's location, or during SSR the URL of the page being rendered. */
export function currentPath(): string | undefined {
  const location = browserLocation()
  if (location !== undefined) return location.pathname
  const rendering = (globalThis as unknown as Record<symbol, unknown>)[RENDERING_URL]
  const url = typeof rendering === 'function' ? (rendering as () => unknown)() : undefined
  return typeof url === 'string' ? new URL(url, 'http://localhost').pathname : undefined
}
