import type { HeadManager, Page } from '@inertiajs/core'
import { createContext } from 'solid-js'

/** The current page: a Solid store, so reading `page.props.x` inside JSX or an effect is reactive. */
export const PageContext = createContext<Page>()

/** The head manager of the running app (core's createHeadManager), used by Head. */
export const HeadContext = createContext<HeadManager>()
