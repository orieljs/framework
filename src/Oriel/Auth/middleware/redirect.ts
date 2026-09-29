import { Redirector, type Container, type HttpRequest } from '@orieljs/contracts'

/** A redirect through Http's Redirector when bound (guest() remembers the intended URL), else a bare 302. */
export async function redirectTo(container: Container, request: HttpRequest, url: string, guest = false): Promise<Response> {
  if (container.bound(Redirector)) {
    const redirector = container.make(Redirector) as Redirector & { guest?(path: string): { toResponse(r: unknown): unknown } }
    const redirect = guest && typeof redirector.guest === 'function' ? redirector.guest(url) : redirector.to(url)
    return (await redirect.toResponse(request)) as Response
  }
  return new Response(null, { status: 302, headers: { Location: url } })
}
