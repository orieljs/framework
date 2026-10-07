import type { Page as CorePage, SharedPageProps } from '@inertiajs/core'
import coreCreateServer from '@inertiajs/core/server'
import { createInertiaApp } from '@orieljs/inertia-vue'
import createServer from '@orieljs/inertia-vue/server'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, test } from 'vitest'
import Show from './pages/ssr/Show.vue'

// No browser globals in this file: createInertiaApp sees `typeof window === 'undefined'`, as in the SSR bundle.
/** A page as the server sends it: page.test-d.ts generates this program's shared props (auth), which the official types now carry. */
type Page = CorePage<SharedPageProps>

const page: Page = {
  component: 'Posts/Show',
  props: { post: { title: 'Hello </script><b>' }, auth: { user: null }, errors: {} },
  url: '/posts/1',
  version: 'v1',
  rescuedProps: [],
  rememberedState: {},
  flash: {},
}

/** What the SSR entry @orieljs/vite generates does: createInertiaApp() without a page returns the render function. */
async function renderPage(current: Page) {
  const render = await createInertiaApp({ resolve: (name) => ({ 'Posts/Show': Show })[name] as never })
  return render!(current, renderToString)
}

describe('server-side rendering', () => {
  test('./server is the Inertia SSR server (createServer from @inertiajs/core/server)', () => {
    expect(createServer).toBe(coreCreateServer)
  })

  test('renders the page into a server-rendered #app after the page script', async () => {
    const { body } = await renderPage(page)
    expect(body).toMatch(/^<script data-page="app" type="application\/json">.*<\/script><div data-server-rendered="true" id="app">/)
    expect(body).toContain('<h1 data-testid="title">Hello &lt;/script&gt;&lt;b&gt;</h1>')
    expect(body).toContain('<span data-testid="url">/posts/1</span>')
    expect(body).toContain('<a data-testid="back" href="/posts">Back</a>')
  })

  test('the page script escapes the props so they cannot close it', async () => {
    const { body } = await renderPage(page)
    const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/.exec(body)![1]!
    expect(body.split('</script>')).toHaveLength(2)
    expect((JSON.parse(json) as Page).props).toEqual(page.props)
  })

  test('<Head> tags come back as the head', async () => {
    const { head } = await renderPage(page)
    expect(head).toEqual(['<meta name="description" content="A post" data-inertia>', '<title data-inertia="">Hello &lt;/script&gt;&lt;b&gt;</title>'])
  })
})
