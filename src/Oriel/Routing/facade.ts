import { Router, type Abstract } from '@orieljs/contracts'
import { facade } from '@orieljs/support'
import type { BaseRouter } from './BaseRouter'

/**
 * The Route facade: Route.get('/', …), Route.prefix('admin').group(…), Route.resource(…). Typed as the BaseRouter
 * so the extras (permanentRedirect, patterns, has, currentRouteName, …) are available too.
 */
export const Route = facade<BaseRouter>(Router as Abstract<BaseRouter>)
