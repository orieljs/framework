import type { Page } from '@inertiajs/core'
import inertiaCreateServer from '@inertiajs/core/server'
import { createInertiaApp, Head, Link, route } from '@orieljs/inertia-react'
import createServer from '@orieljs/inertia-react/server'
import { defineRoutes } from '@orieljs/inertia-client'
import { renderToString } from 'react-dom/server'
import { beforeAll, expect, test } from 'vitest'

function Other(props: { title: string }) {
  return (
    <main data-page="Conformance/Other">
      <Head title={props.title} />
      <span data-testid="title">{props.title}</span>
      <Link href={route('home')}>Home</Link>
    </main>
  )
}

const page = {
  component: 'Conformance/Other',
  props: { title: 'Other page', auth: { user: { name: 'Ann' } }, errors: {} },
  url: '/other',
  version: 'abc',
  flash: {},
} as unknown as Page

beforeAll(() => {
  defineRoutes({ home: { uri: '/', methods: ['GET', 'HEAD'] } })
})

test('./server is the Inertia SSR server (the production SSR entry starts it)', () => {
  expect(createServer).toBe(inertiaCreateServer)
})

test('the SSR entry renders a page: the page script, the server-rendered markup and the head', async () => {
  // What @orieljs/vite's SSR wrapper generates around resources/js/ssr.tsx.
  const render = await createInertiaApp({
    resolve: (name) => ({ 'Conformance/Other': Other })[name]!,
    title: (title) => `${title} - Oriel`,
  })
  if (typeof render !== 'function') throw new Error('Expected the server render function.')
  const renderPage = (page: Page) => render(page, renderToString)

  const { head, body } = await renderPage(page)

  expect(head).toEqual(['<title data-inertia="">Other page - Oriel</title>'])
  const script = /^<script data-page="app" type="application\/json">(.*?)<\/script>/.exec(body)
  expect(JSON.parse(script![1]!)).toEqual(page)
  expect(body).toContain(
    '<div data-server-rendered="true" id="app"><main data-page="Conformance/Other"><span data-testid="title">Other page</span><a href="/">Home</a></main></div>',
  )
})

test('the page script cannot close the script tag early', async () => {
  const render = await createInertiaApp({ resolve: () => Other })
  if (typeof render !== 'function') throw new Error('Expected the server render function.')
  const hostile = { ...page, props: { ...page.props, title: '</script><script>alert(1)</script><!--<script>' } } as Page
  const { body } = await render(hostile, renderToString)
  expect(body.match(/<\/script>/g)).toHaveLength(1)
  // The data survives the escaping unchanged, and no `<` is left in the script for the parser to act on.
  const content = /^<script data-page="app" type="application\/json">(.*?)<\/script>/.exec(body)![1]!
  expect(JSON.parse(content)).toEqual(hostile)
  expect(content).not.toContain('<')
})
