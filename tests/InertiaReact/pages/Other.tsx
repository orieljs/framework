import { Link, route, type PageProps } from '@orieljs/inertia-react'

export default function Other(props: PageProps<'Conformance/Other'>) {
  return (
    <main data-page="Conformance/Other">
      <span data-testid="title">{props.title}</span>
      <span data-testid="user">{props.auth.user.name}</span>
      <Link data-testid="link-home" href={route('home')}>Home</Link>
    </main>
  )
}
