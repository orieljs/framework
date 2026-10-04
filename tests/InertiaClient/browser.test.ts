import { browserWindow, document } from './conformance/browser'
import { expect, test } from 'vitest'

const scope = globalThis as unknown as Record<string, unknown>

test('the browser harness installs the DOM classes the adapters read', () => {
  for (const name of ['HTMLElement', 'HTMLAnchorElement', 'HTMLInputElement', 'HTMLTemplateElement', 'HTMLTitleElement', 'SVGElement', 'DocumentFragment']) {
    expect(scope[name], name).toBe((browserWindow as unknown as Record<string, unknown>)[name])
  }
})

test("a <title> is an HTMLTitleElement (the official adapters' <Head> checks it)", () => {
  document.head.innerHTML = '<title>Oriel</title>'
  expect(document.head.querySelector('title')).toBeInstanceOf(scope.HTMLTitleElement as new () => unknown)
  document.head.innerHTML = ''
})

test("Node's fetch, Request and Response stay in place for the in-process server", () => {
  expect(scope.fetch).not.toBe((browserWindow as unknown as Record<string, unknown>).fetch)
  expect(scope.Response).not.toBe((browserWindow as unknown as Record<string, unknown>).Response)
})
