import { Gate, type HttpRequest, type Middleware, type Next, type HttpResponse } from '@orieljs/contracts'
import { inject } from '@orieljs/container'

/**
 * Laravel's Authorize middleware (`can:update,post`). Each extra parameter is a quoted literal ('"draft"'), else the
 * route parameter of that name (the bound model), else the name itself (a model name such as `Post`, which selects
 * the policy).
 */
export class Authorize implements Middleware {
  readonly #gate = inject(Gate)

  async handle(request: HttpRequest, next: Next, ability?: string, ...models: string[]): Promise<HttpResponse | Response> {
    if (ability === undefined || ability === '') throw new Error('The can middleware needs an ability: can:update,post.')
    const args = models.map((model) => {
      const quoted = /^['"](.*)['"]$/.exec(model.trim())
      if (quoted) return quoted[1]
      const bound = request.route<unknown>(model)
      return bound === undefined || bound === null ? model.trim() : bound
    })
    await this.#gate.authorize(ability, ...args)
    return next(request)
  }
}
