import type { Renderable } from '@orieljs/view'

export function AppLayout({ title, children }: { title: string; children?: Renderable }) {
  return (
    <html lang="en">
      <head><title>{title}</title></head>
      <body>{children}</body>
    </html>
  )
}
