import { isCurrentRoute, Link, route, usePage, type RouteName } from '@orieljs/inertia-solid'
import { Show, type JSX } from 'solid-js'
import Brand from '@/components/Brand'

interface AuthLayoutProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the card's status region. */
  status?: string
  children?: JSX.Element
}

/**
 * The guest pages: the sky, the brand with Log in and Register (except the page's own), then the glass card with the
 * page's heading and description, the status region and the form. The region is always there, so screen readers
 * announce a message when an update brings it.
 */
export default function AuthLayout(props: AuthLayoutProps) {
  const page = usePage()
  // Reading page.url re-checks the route after every visit.
  const isCurrent = (name: RouteName) => page.url !== '' && isCurrentRoute(name)

  return (
    <div class="sky">
      <header class="sky-header">
        <Brand href="/" />
        <Show when={page.props.auth.user === null}>
          <nav aria-label="Guest" class="flex items-center gap-2.5">
            <Show when={!isCurrent('login')}>
              <Link class="btn btn-ghost" href={route('login')}>
                Log in
              </Link>
            </Show>
            <Show when={!isCurrent('register')}>
              <Link class="btn btn-sm" href={route('register')}>
                Register
              </Link>
            </Show>
          </nav>
        </Show>
      </header>
      <main class="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
        <div class="glass grid gap-8">
          <div class="grid gap-2">
            <h1 class="text-heading font-semibold">{props.title}</h1>
            <p class="description">{props.description}</p>
          </div>
          <p role="status" class="status">
            {props.status}
          </p>
          {props.children}
        </div>
      </main>
    </div>
  )
}
