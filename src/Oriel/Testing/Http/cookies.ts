import { createHmac } from 'node:crypto'
import type { Encrypter } from '@orieljs/contracts'

/** Laravel's CookieValuePrefix: hmac_sha1(name + 'v2', key) + '|' (41 characters), as Auth's EncryptCookies writes it. */
export function cookiePrefix(name: string, key: Uint8Array): string {
  return `${createHmac('sha1', key).update(`${name}v2`).digest('hex')}|`
}

/** What EncryptCookies puts in a browser cookie: encrypt(prefix + value, serialize: false). */
export function encryptCookie(encrypter: Encrypter, name: string, value: string): string {
  return encrypter.encrypt(cookiePrefix(name, encrypter.getKey()) + value, false)
}

/** The plain value of an encrypted cookie, or undefined when it doesn't decrypt or its prefix is wrong. */
export function decryptCookie(encrypter: Encrypter, name: string, value: string): string | undefined {
  try {
    const plain = encrypter.decrypt<string>(value, false)
    const prefix = cookiePrefix(name, encrypter.getKey())
    return plain.startsWith(prefix) ? plain.slice(prefix.length) : undefined
  } catch {
    return undefined
  }
}

export interface ResponseCookie {
  name: string
  /** URI-decoded, still encrypted if the app encrypted it. */
  value: string
  path?: string
  domain?: string
  maxAge?: number
  expires?: Date
  httpOnly: boolean
  secure: boolean
  sameSite?: string
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function parseSetCookie(header: string): ResponseCookie {
  const [pair = '', ...attributes] = header.split(';')
  const eq = pair.indexOf('=')
  const cookie: ResponseCookie = {
    name: decode(pair.slice(0, eq).trim()),
    value: decode(pair.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1')),
    httpOnly: false,
    secure: false,
  }
  for (const attribute of attributes) {
    const at = attribute.indexOf('=')
    const key = (at === -1 ? attribute : attribute.slice(0, at)).trim().toLowerCase()
    const value = at === -1 ? '' : attribute.slice(at + 1).trim()
    if (key === 'path') cookie.path = value
    else if (key === 'domain') cookie.domain = value
    else if (key === 'max-age') cookie.maxAge = Number(value)
    else if (key === 'expires') cookie.expires = new Date(value)
    else if (key === 'httponly') cookie.httpOnly = true
    else if (key === 'secure') cookie.secure = true
    else if (key === 'samesite') cookie.sameSite = value
  }
  return cookie
}

/** Max-Age <= 0 or an Expires in the past: the server is deleting the cookie. */
export function isExpired(cookie: ResponseCookie, now = Date.now()): boolean {
  if (cookie.maxAge !== undefined && !Number.isNaN(cookie.maxAge)) return cookie.maxAge <= 0
  return cookie.expires !== undefined && cookie.expires.getTime() <= now
}

export function responseCookies(response: Response): ResponseCookie[] {
  return response.headers.getSetCookie().map(parseSetCookie)
}

export function cookieHeader(cookies: Map<string, string>): string {
  return [...cookies].map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join('; ')
}
