import { ClassNames, type LiveUpdateResponse } from '@orieljs/framework/contracts'
import { rewriteHtml } from '@orieljs/obfuscate'
import { expect, test } from 'vitest'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

const t = LiveTest.boot()

const MAP = { flex: 'k2a9', 'items-center': 'p0zz', 'opacity-50': 'q7m1', panel: 'w3bb' }

test("a scrambled build: the first render and an update's HTML use the short names, Live's class attributes too", async () => {
  t.app.instance(ClassNames, { active: true, html: (html: string) => rewriteHtml(html, MAP) })
  const page = await t.get('/styled')
  expect(page.content).toContain('class="k2a9 p0zz"')
  expect(page.content).toContain('o:loading-class="q7m1"')
  const snapshot = snapshotOf(page.content)
  const reply = JSON.parse((await postUpdate(t, { snapshot, calls: [{ method: 'toggle' }] })).content) as LiveUpdateResponse
  const html = reply.components[0]!.effects.html!
  expect(html).toMatch(/^<div o:id="[^"]+" class="k2a9 p0zz">/)
  expect(html).toContain('<p class="w3bb">Hello</p>')
  expect(html).not.toContain('items-center')
})

test('without a scrambled build, the HTML keeps the names as written', async () => {
  const snapshot = snapshotOf((await t.get('/styled')).content)
  const reply = JSON.parse((await postUpdate(t, { snapshot, calls: [{ method: 'toggle' }] })).content) as LiveUpdateResponse
  expect(reply.components[0]!.effects.html).toMatch(/^<div o:id="[^"]+" class="flex items-center">/)
})
