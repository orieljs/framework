import type { ResourceOptions } from '@orieljs/contracts'
import { Str } from '@orieljs/support'

export type ResourceMethod = 'index' | 'create' | 'store' | 'show' | 'edit' | 'update' | 'destroy'

export interface ResourceRoute {
  readonly method: ResourceMethod
  readonly verbs: readonly string[]
  readonly uri: string
  readonly name: string
}

/** Laravel's order (ResourceRegistrar::$resourceDefaults). */
const DEFAULTS: readonly ResourceMethod[] = ['index', 'create', 'store', 'show', 'edit', 'update', 'destroy']
const API_DEFAULTS: readonly ResourceMethod[] = ['index', 'store', 'show', 'update', 'destroy']

/** 'blog-posts' → 'blog_post' (Laravel's getResourceWildcard), unless options.parameters renames it. */
function wildcard(segment: string, options: ResourceOptions): string {
  const renamed = options.parameters?.[segment]
  return (renamed ?? Str.singular(segment)).replace(/-/g, '_')
}

/**
 * The routes Route.resource()/apiResource() register. 'photos.comments' nests:
 * photos/{photo}/comments/{comment}, named photos.comments.*.
 */
export function resourceRoutes(name: string, options: ResourceOptions = {}, api = false): ResourceRoute[] {
  const segments = name.split('.')
  const last = segments.at(-1)!
  const base = [...segments.slice(0, -1).map((segment) => `${segment}/{${wildcard(segment, options)}}`), last].join('/')
  const member = `${base}/{${wildcard(last, options)}}`

  let methods = api ? API_DEFAULTS : DEFAULTS
  if (options.only !== undefined) methods = methods.filter((method) => options.only!.includes(method))
  if (options.except !== undefined) methods = methods.filter((method) => !options.except!.includes(method))

  const table: Record<ResourceMethod, { verbs: string[]; uri: string }> = {
    index: { verbs: ['GET', 'HEAD'], uri: base },
    create: { verbs: ['GET', 'HEAD'], uri: `${base}/create` },
    store: { verbs: ['POST'], uri: base },
    show: { verbs: ['GET', 'HEAD'], uri: member },
    edit: { verbs: ['GET', 'HEAD'], uri: `${member}/edit` },
    update: { verbs: ['PUT', 'PATCH'], uri: member },
    destroy: { verbs: ['DELETE'], uri: member },
  }
  return methods.map((method) => ({
    method,
    verbs: table[method].verbs,
    uri: table[method].uri,
    name: options.names?.[method] ?? `${name}.${method}`,
  }))
}
