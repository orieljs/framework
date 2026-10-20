import { Form, Head, InfiniteScroll, Link, usePoll, usePrefetch, useRemember, type LayoutComponent, type PageModule } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'
import { pages as fixtures } from '../pages'
import Home from '../pages/Home'
import Other from '../pages/Other'

/** A persistent layout: hydration must claim its nodes, and the visit from Other to Home must keep them. */
const SiteLayout: LayoutComponent = (props: { auth: { user: { name: string } }; children?: JSX.Element }) => (
  <div data-testid="site-layout">
    <header>Signed in as {props.auth.user.name}</header>
    {props.children}
  </div>
)

/** Head tags holding what a replacement string (`$&`, `$1`) or a tag (`>`) would read as its own. */
function HeadTags() {
  return (
    <main data-page="Ssr/HeadTags">
      <Head>
        <meta head-key={'title-$&-$1'} property="og:title" content="Other" />
        <meta name="description" content="a > b" head-key="description" />
      </Head>
    </main>
  )
}

/** Links with classes, as the starter kits write them. */
function Links() {
  return (
    <nav data-page="Ssr/Links">
      <Link href="/dashboard" class="nav-link" aria-current="page">
        Dashboard
      </Link>
      <Link href="/logout" method="post" as="button" class="btn btn-secondary">
        Log out
      </Link>
      <Link href="/plain">Plain</Link>
    </nav>
  )
}

/** The helpers on the server: they render their markup and leave polling, prefetch and history to the browser. */
function Helpers() {
  const poll = usePoll(1000)
  const prefetch = usePrefetch()
  const [step] = useRemember(2, 'Helpers/step')
  return (
    <main data-page="Ssr/Helpers">
      <p data-testid="state">{`${poll.polling} ${prefetch.isPrefetched} ${step()}`}</p>
      <InfiniteScroll data="items" class="list">
        <p>Item</p>
      </InfiniteScroll>
      <Form action="/form" method="post" class="form">
        {(form) => <input name="title" aria-invalid={form.hasErrors ? 'true' : 'false'} />}
      </Form>
    </main>
  )
}

/** The conformance pages, with Home and Other in a shared layout, and pages only the SSR tests render. */
export const pages: Record<string, PageModule> = {
  ...fixtures,
  'Conformance/Home': { default: Home, layout: SiteLayout },
  'Conformance/Other': { default: Other, layout: SiteLayout },
  'Ssr/HeadTags': HeadTags,
  'Ssr/Links': Links,
  'Ssr/Helpers': Helpers,
}
