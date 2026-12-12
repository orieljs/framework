import { Redirector, type Container, type HttpRequest } from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'

/** A redirect through Http's Redirector when bound (guest() remembers the intended URL), else a bare 302. */
export async function redirectTo(container: Container, request: HttpRequest, url: string, guest = false): Promise<HttpResponse> {
  if (container.bound(Redirector)) {
    const redirector = container.make(Redirector)
    const redirect = guest ? redirector.guest(url) : redirector.to(url)
    return HttpResponse.from(await redirect.toResponse(request))
  }
  return new HttpResponse(null, { status: 302, headers: { Location: url } })
}
