import { config } from '@orieljs/framework'

/** The mark and the app's name, linking to `href` (the welcome page, or the dashboard once signed in). */
export default function Brand({ href }: { href: string }) {
  return (
    <a class="brand" href={href}>
      <img src="/favicon.svg" alt="" width="24" height="26" />
      {String(config('app.name', 'Oriel'))}
    </a>
  )
}
