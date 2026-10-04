import { Head, type LayoutComponent, type PageModule } from '@orieljs/inertia-solid'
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

/** The conformance pages, with Home and Other in a shared layout, and a page of head tags (only the SSR tests render these). */
export const pages: Record<string, PageModule> = {
  ...fixtures,
  'Conformance/Home': { default: Home, layout: SiteLayout },
  'Conformance/Other': { default: Other, layout: SiteLayout },
  'Ssr/HeadTags': HeadTags,
}
