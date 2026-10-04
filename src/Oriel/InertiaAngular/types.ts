import type { Type } from '@angular/core'
import type { Page } from '@inertiajs/core'

/** A persistent layout: a standalone component that renders the page through `<ng-content />`. */
export type LayoutComponent = Type<unknown>

/**
 * A page: a standalone component whose signal inputs receive the page props by name. `static layout` sets its
 * persistent layout, or several (outermost first), kept alive across visits to pages with the same layouts.
 */
export type PageComponent = Type<unknown> & { layout?: LayoutComponent | readonly LayoutComponent[] }

/** What a resolver returns: the page class, or its module (`import('./pages/Home.component')`). */
export type PageModule = PageComponent | { default: PageComponent }

/** Finds the page for a component name (`import.meta.glob` in an app, or the `pages` shorthand of the Vite plugin). */
export type PageResolver = (name: string, page?: Page) => PageModule | Promise<PageModule>
