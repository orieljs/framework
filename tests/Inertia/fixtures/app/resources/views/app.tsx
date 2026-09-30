import { inertiaBody, inertiaHead } from '@orieljs/inertia'
import type { InertiaPage } from '@orieljs/contracts'

export default function App({ page }: { page: InertiaPage }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>Oriel</title>
        {inertiaHead(page)}
      </head>
      <body>{inertiaBody(page)}</body>
    </html>
  )
}
