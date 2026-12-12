import { ViewFactory } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { RoutingError } from './errors'

/** The marker View's elements carry (Symbol.for, so Routing needn't import View). */
const ELEMENT = Symbol.for('oriel:view.element')

/** Laravel's Router::toResponse: turns whatever an action returned into a Response. */
export async function toResponse(request: unknown, value: unknown): Promise<HttpResponse> {
  if (value instanceof HttpResponse) return value
  if (value instanceof Response) return HttpResponse.from(value)
  if (value === null || value === undefined) return new HttpResponse(null, { status: 204 })
  if (typeof value === 'string') return html(value)
  if (typeof value !== 'object') return html(String(value))

  // A TSX element: rendered as a view is (an <html> root gets its doctype)
  if ((value as Record<symbol, unknown>)[ELEMENT] === true) return html(await renderElement(value))

  const candidate = value as Record<string, unknown>
  // Responsable (redirects, Inertia responses, …)
  if (typeof candidate.toResponse === 'function') {
    return toResponse(request, await (candidate.toResponse as (request: unknown) => unknown).call(value, request))
  }
  // Renderable (a View from ViewFactory.make())
  if (typeof candidate.render === 'function') return html(String(await (candidate.render as () => unknown).call(value)))
  // Htmlable
  if (typeof candidate.toHtml === 'function') return html(String((candidate.toHtml as () => unknown).call(value)))
  if (typeof candidate.toJSON !== 'function') {
    // Jsonable, then Arrayable
    if (typeof candidate.toJson === 'function') return json(String((candidate.toJson as () => unknown).call(value)))
    if (typeof candidate.toArray === 'function') return json(JSON.stringify((candidate.toArray as () => unknown).call(value)))
  }
  // Plain objects, arrays, models and collections (via toJSON)
  return json(JSON.stringify(value))
}

async function renderElement(element: unknown): Promise<string> {
  const container = currentContainer()
  if (container === undefined || !container.bound(ViewFactory)) {
    throw new RoutingError('Returning a TSX element needs the View service provider.')
  }
  return container.make(ViewFactory).renderToString(element)
}

function html(body: string): HttpResponse {
  return new HttpResponse(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}

/** Explicit header: Response.json() says 'application/json' on Node but adds ';charset=utf-8' on Bun. */
function json(body: string): HttpResponse {
  return new HttpResponse(body, { headers: { 'content-type': 'application/json' } })
}
