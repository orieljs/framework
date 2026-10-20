import { config } from '@orieljs/framework'

/** The mark and the app's name, as a link to `href`. */
export default function Brand({ href }: { href: string }) {
  return (
    <a class="brand" href={href}>
      <img src="/favicon.svg" alt="" width="24" height="26" />
      {String(config('app.name', 'Oriel'))}
    </a>
  )
}
