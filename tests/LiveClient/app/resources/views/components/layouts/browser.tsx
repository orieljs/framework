import type { Renderable } from '@orieljs/view'

/** A page that loads the Live client, as an app's does: the layout of the browser story's components. */
export default function BrowserLayout({ children, title }: { children?: Renderable; title?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title ?? 'Live'}</title>
        <script type="module" dangerouslySetInnerHTML={{ __html: "import { Live } from '/live.js'\nLive.start()" }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
