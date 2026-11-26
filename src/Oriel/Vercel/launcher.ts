/**
 * The function's entry (`index.mjs` in `.vercel/output/functions/index.func`): registers tsx as the app's `oriel`
 * file does, boots the app once per function instance, and hands each request to the Node request handler `serve`
 * uses. Public files never reach it: Vercel serves them from `static/`. A boot that fails answers a plain 500, logs
 * the error, and is tried again on the next request. Logs go to stderr unless `LOG_CHANNEL` is set, since the
 * function can't write files, and Vercel's proxy is trusted unless the app lists its own. The terminate work
 * (`dispatchAfterResponse()` jobs, terminable middleware) goes to Vercel's `waitUntil()`, read from the request
 * context its runtime keeps, as `@vercel/functions` reads it, so the function answers without waiting for it.
 */
export const LAUNCHER = `// Oriel on Vercel: boots the app once per function instance and hands it each request.
import { fileURLToPath } from 'node:url'

let ready

// Vercel's waitUntil(), as @vercel/functions reads it: the request context its runtime keeps on globalThis.
const REQUEST_CONTEXT = Symbol.for('@vercel/request-context')
function waitUntil() {
  const context = globalThis[REQUEST_CONTEXT]?.get?.()
  return typeof context?.waitUntil === 'function' ? (work) => context.waitUntil(work) : undefined
}

async function boot() {
  // Vercel's disk is read-only, so a log file can't open; stderr is what Vercel's log view shows.
  process.env.LOG_CHANNEL ??= 'stderr'
  if (!process.versions.bun) {
    const { register } = await import('tsx/esm/api')
    register({ tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url)) })
  }
  const { createApplication } = await import('./bootstrap/app.ts')
  const { nodeRequestHandler } = await import('@orieljs/framework')
  const { ConfigRepository } = await import('@orieljs/framework/contracts')
  const app = await createApplication()
  await app.boot()
  // Every request comes through Vercel's proxy, which sets the X-Forwarded-* headers itself: trust it, unless the app
  // lists its own proxies, so that URLs keep the browser's https and ip() is the visitor's.
  const config = app.make(ConfigRepository)
  const proxies = config.get('http.trusted_proxies', [])
  if (proxies === undefined || proxies === null || proxies.length === 0) config.set('http.trusted_proxies', '*')
  return nodeRequestHandler(app, { fallbackHost: 'localhost', waitUntil })
}

export default async function handler(req, res) {
  let handle
  try {
    ready ??= boot()
    handle = await ready
  } catch (error) {
    ready = undefined
    console.error(error)
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('content-type', 'text/plain; charset=utf-8')
    }
    res.end('Internal Server Error')
    return
  }
  await handle(req, res)
}
`
