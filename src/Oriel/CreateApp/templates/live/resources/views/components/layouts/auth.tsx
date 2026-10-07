import type { Renderable } from '@orieljs/framework'
import Head from '../../partials/head'

/** The guest pages' document (log in, register, password reset, email verification). */
export default function AuthLayout({ title, children }: { title?: string; children?: Renderable }) {
  return (
    <html lang="en">
      <Head title={title} />
      <body class="min-h-screen antialiased">{children}</body>
    </html>
  )
}
