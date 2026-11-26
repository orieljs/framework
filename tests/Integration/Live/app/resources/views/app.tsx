import { inertiaBody, inertiaHead } from '@orieljs/framework'
import type { InertiaPage } from '@orieljs/framework/contracts'

/** The Inertia root view. Its script is a tracked asset the Live pages don't have, as an app's two Vite inputs are. */
export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        {inertiaHead(page)}
        <title>Inertia</title>
        <script type="module" src="/inertia.js" data-navigate-track />
      </head>
      <body>{inertiaBody(page)}</body>
    </html>
  )
}
