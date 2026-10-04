import { Link, route, usePage, type PageProps } from '@orieljs/inertia-react'

export default function Home(props: PageProps<'Conformance/Home'>) {
  const page = usePage<'Conformance/Home'>()
  return (
    <main data-page="Conformance/Home">
      <span data-testid="counter">{props.counter}</span>
      <span data-testid="stable">{props.stable}</span>
      <span data-testid="user">{props.auth.user.name}</span>
      <span data-testid="flash">{String(page.flash.saved ?? '')}</span>
      <Link data-testid="link-other" href={route('other')}>Other</Link>
      <Link data-testid="reload-counter" href={route('home')} only={['counter']} preserveState>Reload</Link>
      <Link data-testid="link-deferred" href={route('deferred')}>Deferred</Link>
      <Link data-testid="put-item" href={route('items.update', { item: 1 })} method="put" as="button">Update</Link>
    </main>
  )
}
