import { route } from '@orieljs/inertia-angular'

/** route() for the conformance app's names: registered at run time (defineRoutes), so not in this program's RouteList. */
export const url = route as unknown as (name: string, parameters?: Record<string, unknown>) => string
