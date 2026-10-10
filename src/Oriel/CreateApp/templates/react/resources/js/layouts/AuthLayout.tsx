import type { ReactNode } from 'react'
import Status from '@/components/Status'

interface AuthLayoutProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the column's status region. */
  status?: string
  children: ReactNode
}

/** The guest pages' column: the page's heading and description, the status region, then the page's form. */
export default function AuthLayout({ title, description, status, children }: AuthLayoutProps) {
  return (
    <main className="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div className="grid gap-2">
        <h1 className="text-heading font-semibold">{title}</h1>
        <p className="text-dim">{description}</p>
      </div>
      <Status message={status} />
      {children}
    </main>
  )
}
