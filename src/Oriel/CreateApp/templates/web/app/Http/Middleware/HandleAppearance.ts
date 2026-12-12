import { request } from '@orieljs/framework'
import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/framework/contracts'

/** The choices on Settings → Appearance. New apps start on System. */
export type Appearance = 'light' | 'dark' | 'system'

export const APPEARANCES: readonly Appearance[] = ['light', 'dark', 'system']

const chosen = new WeakMap<HttpRequest, Appearance>()

/**
 * Laravel's HandleAppearance: the `appearance` cookie (light, dark or system; anything else reads as system) for this
 * request's views. Kept per request, not with View.share(), which every request in the process would see.
 */
export class HandleAppearance implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    chosen.set(request, HandleAppearance.parse(request.cookie('appearance')))
    return next(request)
  }

  /** A cookie's value as an appearance: system unless it is one of the three. */
  static parse(value: string | undefined): Appearance {
    return APPEARANCES.find((appearance) => appearance === value) ?? 'system'
  }
}

/** The current request's appearance, as HandleAppearance read it (system outside the web middleware). */
export function appearance(): Appearance {
  return chosen.get(request()) ?? 'system'
}
