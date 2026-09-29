import { pathToFileURL } from 'node:url'
import type { Application, Router } from '@orieljs/contracts'

/** A route file may export a function instead of (or as well as) calling the Route facade at the top level. */
export type RouteFileCallback = (router: Router) => void | Promise<void>

let generation = 0

/**
 * Imports a route file inside app.run(), so the Route facade in it resolves this application. Each load adds a
 * fresh `?oriel-routes=<n>` query: ESM caches modules, and a fresh app per test must register its routes again.
 * A default export that is a function is called with the router.
 */
export async function loadRoutesFrom(app: Application, router: Router, file: string): Promise<void> {
  const url = `${pathToFileURL(file).href}?oriel-routes=${++generation}`
  const module = (await app.run(() => import(/* @vite-ignore */ url))) as { default?: unknown }
  if (typeof module.default === 'function') await app.run(() => (module.default as RouteFileCallback)(router))
}

/** The health route's page (Laravel's `/up`): 200 as long as the application boots and handles requests. */
export function healthResponse(): Response {
  const html =
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Application up</title>\n</head>\n' +
    '<body><h1>Application up</h1></body>\n</html>'
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
}
