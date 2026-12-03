import { sealData, unsealData } from 'iron-session'
import { NextResponse, type NextRequest } from 'next/server'

// The session for /page: an iron-session cookie (Next.js has no session of its own), read and written here, its
// visit count passed to the page in a request header.
const password = process.env.SESSION_SECRET ?? ''
const cookie = 'bench_session'

export async function proxy(request: NextRequest) {
  const sealed = request.cookies.get(cookie)?.value
  const data = sealed ? await unsealData<{ visits?: number }>(sealed, { password }) : {}
  const visits = (data.visits ?? 0) + 1
  const headers = new Headers(request.headers)
  headers.set('x-visits', String(visits))
  const response = NextResponse.next({ request: { headers } })
  response.cookies.set(cookie, await sealData({ visits }, { password }), { httpOnly: true, sameSite: 'lax', path: '/' })
  return response
}

export const config = { matcher: ['/page'] }
