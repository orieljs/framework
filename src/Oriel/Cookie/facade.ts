import { CookieJar, HttpRequest, type Cookie as CookieShape } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'

/** The Cookie facade: the request's jar, plus get()/has() reading the (decrypted) request cookies. */
export const Cookie = facade(CookieJar, {
  get: (name: string, defaultValue?: string): string | undefined => inject(HttpRequest).cookie(name) ?? defaultValue,
  has: (name: string): boolean => inject(HttpRequest).cookie(name) !== undefined,
})

/** cookie(): the jar; cookie(name, value, minutes?, options?): a new cookie (queue it, or attach it to a redirect). */
export function cookie(): CookieJar
export function cookie(name: string, value: string, minutes?: number, options?: Partial<Omit<CookieShape, 'name' | 'value' | 'minutes'>>): CookieShape
export function cookie(
  name?: string,
  value?: string,
  minutes?: number,
  options?: Partial<Omit<CookieShape, 'name' | 'value' | 'minutes'>>,
): CookieJar | CookieShape {
  const jar = inject(CookieJar)
  return name === undefined ? jar : jar.make(name, value ?? '', minutes, options)
}
