import { usePage } from '@orieljs/inertia-solid'

/** The mark and the app's name, as a link to `href`. */
export default function Brand(props: { href: string }) {
  const page = usePage()

  return (
    <a class="brand" href={props.href}>
      <img src="/favicon.svg" alt="" width="24" height="26" />
      {page.props.name}
    </a>
  )
}
