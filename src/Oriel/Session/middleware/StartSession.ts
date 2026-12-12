import { randomInt } from 'node:crypto'
import { ConfigRepository, Container, ExceptionHandler, Session, type HttpRequest, type Middleware, type Next, type HttpResponse } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import type { SessionConfig } from '../SessionManager'
import type { Store } from '../Store'
import { attachCookie, sessionCookie } from './cookies'

/**
 * Laravel's StartSession: loads the session named by the cookie, runs the request, remembers the previous URL,
 * sends the session cookie and saves the session. Http renders errors inside the pipeline, so the "after" part
 * always runs and flashed errors are saved.
 */
export class StartSession implements Middleware {
  readonly #container = inject(Container)
  readonly #config = inject(ConfigRepository)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const config = this.#config.get<SessionConfig>('session', {})
    if (config.driver === undefined || config.driver === null) return next(request)

    const session = this.#container.make(Session) as Session & Partial<Pick<Store, 'setId' | 'getName' | 'getHandler'>>
    session.setId?.(request.cookie(session.getName?.() ?? config.cookie ?? 'oriel_session'))
    await session.start()
    await this.#collectGarbage(session, config)

    let response = await next(request)
    this.#storeCurrentUrl(request, session)
    response = attachCookie(
      response,
      sessionCookie(
        config,
        {
          name: (session as Partial<Pick<Store, 'getName'>>).getName?.() ?? config.cookie ?? 'oriel_session',
          value: session.getId(),
          httpOnly: config.http_only ?? true,
        },
        request,
      ),
    )
    await session.save()
    return response
  }

  /**
   * Laravel's lottery: on average lottery[0] requests out of lottery[1] clean up expired sessions. A clean-up that
   * fails (two processes deleting the same rows can deadlock, and the database picks one) is reported, and the request
   * goes on: the next clean-up takes what this one left.
   */
  async #collectGarbage(session: Partial<Pick<Store, 'getHandler'>>, config: SessionConfig): Promise<void> {
    const [chances, outOf] = config.lottery ?? [2, 100]
    if (session.getHandler === undefined || randomInt(1, outOf + 1) > chances) return
    try {
      await session.getHandler().gc((config.lifetime ?? 120) * 60)
    } catch (error) {
      if (this.#container.bound(ExceptionHandler)) await this.#container.make(ExceptionHandler).report(error)
    }
  }

  #storeCurrentUrl(request: HttpRequest, session: Session): void {
    const prefetch = request.header('purpose') === 'prefetch' || request.header('sec-purpose') === 'prefetch'
    if (request.isMethod('GET') && !request.ajax() && !prefetch) session.setPreviousUrl(request.fullUrl())
  }
}
