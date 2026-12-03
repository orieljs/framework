import { connection } from 'next/server'

// connection(): answered per request, not prerendered at build (the default config has cacheComponents on).
export async function GET() {
  await connection()
  return new Response('Hello, World!', { headers: { 'content-type': 'text/plain' } })
}
