import type { InertiaPage } from '@orieljs/contracts'
import { inertiaBody, inertiaHead, pageJson, pageMarkup } from '@orieljs/inertia'
import { expect, test } from 'vitest'

const page: InertiaPage = { component: 'Home', props: { html: '</script><b>&amp;</b>' }, url: '/a/b', version: '' }

test('pageJson() escapes slashes and angle brackets, and nothing else', () => {
  const json = pageJson(page)
  expect(json).toBe('{"component":"Home","props":{"html":"\\u003c\\/script\\u003e\\u003cb\\u003e&amp;\\u003c\\/b\\u003e"},"url":"\\/a\\/b","version":""}')
  expect(JSON.parse(json)).toEqual(page)
})

test('pageMarkup() is the page script followed by the empty mount element', () => {
  expect(pageMarkup(page, 'root')).toBe(`<script data-page="root" type="application/json">${pageJson(page)}</script><div id="root"></div>`)
})

test('without a container (no SSR gateway) the head is empty and the body is the client-side markup', async () => {
  expect((await inertiaHead(page)).toHtml()).toBe('')
  expect((await inertiaBody(page)).toHtml()).toBe(pageMarkup(page))
})
