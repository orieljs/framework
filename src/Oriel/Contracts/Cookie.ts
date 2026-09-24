import { token } from './Container'

export interface Cookie {
  name: string
  value: string
  /** Minutes until expiry. 0 = session cookie, negative = delete. */
  minutes: number
  path: string
  domain?: string
  secure: boolean
  httpOnly: boolean
  sameSite: 'lax' | 'strict' | 'none'
}

export interface CookieJar {
  make(name: string, value: string, minutes?: number, options?: Partial<Omit<Cookie, 'name' | 'value' | 'minutes'>>): Cookie
  forever(name: string, value: string): Cookie
  forget(name: string): Cookie
  /** Queue a cookie to attach to the outgoing response (scoped per request). */
  queue(cookie: Cookie): void
  queued(): Cookie[]
}
export const CookieJar = token<CookieJar>('Cookie.Jar')
