import { Container, InertiaFactory, type HttpRequest, type HttpResponse, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'

/** Encrypts the browser history state of the pages behind it (route middleware alias `inertia.encrypt`). */
export class EncryptHistory implements Middleware {
  readonly #container = inject(Container)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    this.#container.make(InertiaFactory).encryptHistory()
    return next(request)
  }
}
