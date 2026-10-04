import { Link, route, usePage } from '@orieljs/inertia-solid'

// The conformance routes are registered at run time (defineRoutes), not in the generated RouteList.
const url = route as unknown as (name: string, parameters?: Record<string, unknown>) => string

export default function Home(props: { counter: number; stable: string; auth: { user: { name: string } } }) {
  const page = usePage()
  return (
    <main data-page="Conformance/Home">
      <span data-testid="counter">{props.counter}</span>
      <span data-testid="stable">{props.stable}</span>
      <span data-testid="user">{props.auth.user.name}</span>
      <span data-testid="flash">{String(page.flash.saved ?? '')}</span>
      <Link data-testid="link-other" href={url('other')}>Other</Link>
      <Link data-testid="reload-counter" href={url('home')} only={['counter']} preserveState>Reload</Link>
      <Link data-testid="link-deferred" href={url('deferred')}>Deferred</Link>
      <Link data-testid="put-item" href={url('items.update', { item: 1 })} method="put" as="button">Update</Link>
    </main>
  )
}
