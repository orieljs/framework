import type { Renderable } from '@orieljs/framework'

export default function Layout({ children, title }: { children?: Renderable; title?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title ?? 'Live'}</title>
      </head>
      <body>{children}</body>
    </html>
  )
}
