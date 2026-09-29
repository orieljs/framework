/** Laravel's Router::toResponse: turns whatever an action returned into a Response. */
export async function toResponse(request: unknown, value: unknown): Promise<Response> {
  if (value instanceof Response) return value
  if (value === null || value === undefined) return new Response(null, { status: 204 })
  if (typeof value === 'string') return html(value)
  if (typeof value !== 'object') return html(String(value))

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

function html(body: string): Response {
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}

/** Explicit header: Response.json() says 'application/json' on Node but adds ';charset=utf-8' on Bun. */
function json(body: string): Response {
  return new Response(body, { headers: { 'content-type': 'application/json' } })
}
