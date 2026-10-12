import { config, inertiaBody, inertiaHead, vite } from '@orieljs/framework'
import type { InertiaPage } from '@orieljs/framework/contracts'
import AppearanceScript, { appearanceClass } from './partials/appearance'

/** The page every Inertia response renders first: the stylesheet and the Angular entry, then the page in #app. */
export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en" class={appearanceClass()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <AppearanceScript />
        <title inertia>{String(config('app.name'))}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        {vite(['resources/css/app.css', 'resources/js/app.ts'])}
        {inertiaHead(page)}
      </head>
      <body class="min-h-screen antialiased">{inertiaBody(page)}</body>
    </html>
  )
}
