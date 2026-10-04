import type { Page } from '@inertiajs/core'
import { createInertiaApp, usePage } from '@orieljs/inertia-react'
import { renderToString } from 'react-dom/server'
import { expect, test } from 'vitest'

function Show() {
  const page = usePage<'Conformance/Other'>()
  return <p>{`${page.component} ${page.url} ${page.props.title} ${page.props.auth.user.name} ${String(page.flash.saved)}`}</p>
}

test('usePage() is the current page, with its props, the shared props and the flash data', async () => {
  const page = {
    component: 'Conformance/Other',
    props: { title: 'Other page', auth: { user: { name: 'Ann' } }, errors: {} },
    url: '/other',
    version: null,
    flash: { saved: 'yes' },
  } as unknown as Page
  // No window here: createInertiaApp returns the server render function (what the SSR entry calls).
  const render = await createInertiaApp({ resolve: () => Show })
  if (typeof render !== 'function') throw new Error('Expected the server render function.')
  const { body } = await render(page, renderToString)
  expect(body).toContain('<p>Conformance/Other /other Other page Ann yes</p>')
})
