import type { Renderable } from '@orieljs/view'

export default function Layout({ children, title }: { children?: Renderable; title?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="page" content={title ?? 'Live'} />
        <title>{title ?? 'Live'}</title>
      </head>
      <body>{children}</body>
    </html>
  )
}
