import { usePage } from '@orieljs/inertia-react'

/** The mark and the app's name, linking to `href` (the welcome page, or the dashboard once signed in). */
export default function Brand({ href }: { href: string }) {
  const { name } = usePage().props

  return (
    <a className="brand" href={href}>
      <img src="/favicon.svg" alt="" width={24} height={26} />
      {name}
    </a>
  )
}
