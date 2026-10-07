import type { ReactNode } from 'react'

interface AuthLayoutProps {
  title: string
  description: string
  children: ReactNode
}

/** The guest pages' column: the page's heading and description, then its content. */
export default function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return (
    <main className="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div className="grid gap-2">
        <h1 className="text-heading font-semibold">{title}</h1>
        <p className="text-dim">{description}</p>
      </div>
      {children}
    </main>
  )
}
