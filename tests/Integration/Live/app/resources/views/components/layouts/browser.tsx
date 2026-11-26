import type { Renderable } from '@orieljs/framework'

/** The Live pages' own layout in the Inertia app: it loads the Live client (an app's second Vite input), not Inertia's. */
export default function BrowserLayout({ children, title }: { children?: Renderable; title?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title ?? 'Live'}</title>
        <script type="module" src="/live-start.js" data-navigate-track />
      </head>
      <body>{children}</body>
    </html>
  )
}
