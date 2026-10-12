import { inertiaBody, inertiaHead, vite } from '@orieljs/framework'
import type { InertiaPage } from '@orieljs/framework/contracts'
import AppearanceScript, { appearanceClass } from './partials/appearance'

/**
 * The root view of every Inertia page: the stylesheet and the Svelte entry, then the server-rendered page. Each page
 * sets its <title> with <svelte:head>, which the server renders into the head, so there is no <title inertia> here.
 */
export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en" class={appearanceClass()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <AppearanceScript />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        {vite(['resources/css/app.css', 'resources/js/app.ts'])}
        {inertiaHead(page)}
      </head>
      <body class="min-h-screen antialiased">{inertiaBody(page)}</body>
    </html>
  )
}
