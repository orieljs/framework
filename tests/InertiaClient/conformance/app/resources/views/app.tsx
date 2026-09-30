import { inertiaBody, inertiaHead } from '@orieljs/framework'
import type { InertiaPage } from '@orieljs/framework/contracts'

export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        {inertiaHead(page)}
      </head>
      <body>{inertiaBody(page)}</body>
    </html>
  )
}
