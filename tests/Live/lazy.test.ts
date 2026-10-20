import { ConfigRepository, LiveManager } from '@orieljs/framework/contracts'
import { Live, LiveError } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { LiveTest, postUpdate, snapshotOf, snapshotsOf } from './support/LiveTest'
import { Chart, Dashboard, Mismatched, Revenue } from './support/lazy'

const t = LiveTest.boot()
beforeEach(() => void (Revenue.calls = []))

/** The payload a lazy placeholder carries for its __lazyLoad call. */
const lazyPayload = (html: string): string => {
  const match = /o:lazy(?:-on-load)?="([^"]+)"/.exec(html)
  expect(match).not.toBeNull()
  return match![1]!
}

const mount = (component: unknown, params: Record<string, unknown> = {}) =>
  t.app.run(() => t.app.make(LiveManager).mount(component as never, params))

describe('a lazy component', () => {
  test('renders its placeholder with its default state and leaves mount() for later', async () => {
    const html = await mount(Revenue, { lazy: true, year: 2026 })
    expect(html).toMatch(/^<div o:snapshot="[^"]+" o:effects="[^"]+" o:id="[^"]+" o:lazy="[^"]+" class="placeholder">Loading 2026…<\/div>$/)
    expect(Revenue.calls).toEqual([])
    expect(snapshotOf(html).data).toEqual({ year: 0, since: null, total: 0 })
  })

  test("lazy='on-load' loads as soon as the page starts instead of when it scrolls into view", async () => {
    expect(await mount(Revenue, { lazy: 'on-load' })).toContain(' o:lazy-on-load="')
  })

  test('static lazy makes every embed lazy (lazy={false} opts out); the default placeholder is an empty div, or live.lazy_placeholder', async () => {
    expect(await mount(Chart)).toMatch(/^<div [^>]*o:lazy="[^"]+"><\/div>$/)
    expect(await mount(Chart, { lazy: false })).toMatch(/^<div [^>]*class="chart">3 points<\/div>$/)
    t.app.make(ConfigRepository).set('live.lazy_placeholder', 'live.placeholder')
    expect(await mount(Chart)).toMatch(/^<div [^>]*o:lazy="[^"]+" class="skeleton">Loading…<\/div>$/)
  })

  test('__lazyLoad mounts with the embed params (dates and models as in state) and renders it, without hydrate()', async () => {
    const html = await mount(Revenue, { lazy: true, year: 2026, since: new Date('2026-01-01T00:00:00Z') })
    const response = await postUpdate(t, { snapshot: snapshotOf(html), calls: [{ method: '__lazyLoad', params: [lazyPayload(html)] }] })
    response.assertOk()
    const { effects } = (response.json() as { components: Array<{ effects: { html: string } }> }).components[0]!
    expect(effects.html).toMatch(/^<div o:id="[^"]+">2026: 4052 since 2026-01-01T00:00:00.000Z<\/div>$/)
    expect(Revenue.calls).toEqual(['mount:2026'])
  })

  test('a payload that was changed, or that belongs to another component, is refused', async () => {
    const first = await mount(Revenue, { lazy: true, year: 2026 })
    const second = await mount(Revenue, { lazy: true, year: 1999 })
    const [body, signature] = lazyPayload(first).split('.')
    const changed = Buffer.from(Buffer.from(body!, 'base64url').toString().replace('2026', '9999')).toString('base64url')
    for (const payload of [`${changed}.${signature}`, lazyPayload(first), 'nonsense']) {
      const response = await postUpdate(t, { snapshot: snapshotOf(payload === lazyPayload(first) ? second : first), calls: [{ method: '__lazyLoad', params: [payload] }] })
      response.assertStatus(403)
    }
    expect(Revenue.calls).toEqual([])
  })

  test('__lazyLoad comes alone: with another call it is refused before the component mounts or the action runs', async () => {
    const html = await mount(Revenue, { lazy: true, year: 2026 })
    const load = { method: '__lazyLoad', params: [lazyPayload(html)] }
    for (const calls of [[load, { method: 'recount' }], [{ method: 'recount' }, load], [load, load]]) {
      ;(await postUpdate(t, { snapshot: snapshotOf(html), calls })).assertStatus(403)
    }
    expect(Revenue.calls).toEqual([])
  })

  test('__lazyLoad with updates is refused before any updating or updated hook runs', async () => {
    const html = await mount(Revenue, { lazy: true, year: 2026 })
    const response = await postUpdate(t, { snapshot: snapshotOf(html), updates: { year: 1 }, calls: [{ method: '__lazyLoad', params: [lazyPayload(html)] }] })
    response.assertStatus(403)
    expect(Revenue.calls).toEqual([])
  })

  test('an invalid payload sent with updates is refused before any hook runs', async () => {
    const html = await mount(Revenue, { lazy: true, year: 2026 })
    const response = await postUpdate(t, { snapshot: snapshotOf(html), updates: { year: 1 }, calls: [{ method: '__lazyLoad', params: ['nonsense'] }] })
    response.assertStatus(403)
    expect(Revenue.calls).toEqual([])
  })

  test('a component whose root element is not its placeholder\'s fails to load, naming both', async () => {
    const html = await mount(Mismatched)
    await expect(
      t.app.run(() => (t.app.make(LiveManager) as unknown as { updateComponent(s: string, u: object, c: unknown[]): Promise<unknown> }).updateComponent(JSON.stringify(snapshotOf(html)), {}, [{ method: '__lazyLoad', params: [lazyPayload(html)] }])),
    ).rejects.toThrow(new LiveError('The lazy component [mismatched] renders a <section> where its placeholder has a <div>: give both the same root element.'))
  })

  test('a full-page one renders its placeholder in the layout, then loads with the route parameters through __lazyLoad', async () => {
    const page = await t.get('/yearly-reports/2026')
    page.assertOk().assertSee('Report 2026 on its way…')
    expect(page.content).toMatch(/<body><section o:snapshot="[^"]+" o:effects="[^"]+" o:id="[^"]+" o:lazy="[^"]+" class="placeholder">/)
    expect(Revenue.calls).toEqual([])
    const response = await postUpdate(t, { snapshot: snapshotOf(page.content), calls: [{ method: '__lazyLoad', params: [lazyPayload(page.content)] }] })
    response.assertOk()
    const { effects } = (response.json() as { components: Array<{ effects: { html: string } }> }).components[0]!
    expect(effects.html).toMatch(/^<section o:id="[^"]+">Report 2026<\/section>$/)
    expect(Revenue.calls).toEqual(['report:2026'])
  })

  test('a lazy child stays a placeholder in its parent; the parent re-renders around it', async () => {
    const html = await mount(Dashboard)
    const [parent, revenue, chart, eager] = snapshotsOf(html)
    expect([revenue!.memo.name, chart!.memo.name, eager!.memo.name]).toEqual(['revenue', 'chart', 'chart'])
    expect(html).toContain('Loading 2026…')
    expect(html).toContain('3 points')
    const response = await postUpdate(t, { snapshot: parent!, updates: { title: 'Sales' } })
    const { effects } = (response.json() as { components: Array<{ effects: { html: string } }> }).components[0]!
    expect(effects.html).toContain('<h1>Sales</h1>')
    expect(effects.html).toContain(`<div o:id="${revenue!.memo.id}"></div>`)
  })
})

describe('Live.test()', () => {
  test('mounts a lazy component as loaded; { lazy: true } shows its placeholder, and __lazyLoad loads it', async () => {
    ;(await Live.test(Chart)).assertSeeText('3 points')
    const revenue = await Live.test(Revenue, { lazy: true, year: 2030 })
    revenue.assertSeeText('Loading 2030…').assertSet('total', 0)
    ;(await revenue.call('__lazyLoad', lazyPayload(revenue.html()))).assertSeeText('2030: 4060').assertSet('total', 4060)
  })
})
