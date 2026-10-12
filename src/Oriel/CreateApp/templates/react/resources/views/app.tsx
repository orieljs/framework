import { config, inertiaBody, inertiaHead, vite, viteReactRefresh } from '@orieljs/framework'
import type { InertiaPage } from '@orieljs/framework/contracts'
import AppearanceScript, { appearanceClass } from './partials/appearance'

/**
 * The root view of every Inertia page (HandleInertiaRequests' rootViewName). The server-rendered head comes first, so
 * its page title is the document's title; the app name is the fallback when the page is rendered in the browser.
 */
export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en" class={appearanceClass()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <AppearanceScript />
        {inertiaHead(page)}
        <title inertia>{String(config('app.name', 'Oriel'))}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        {viteReactRefresh()}
        {vite(['resources/css/app.css', 'resources/js/app.tsx'])}
      </head>
      <body class="min-h-screen antialiased">{inertiaBody(page)}</body>
    </html>
  )
}
