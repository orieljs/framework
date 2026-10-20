import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

/** happy-dom's IntersectionObserver never fires: these are triggered by the test. */
class FakeIntersectionObserver {
  static all: FakeIntersectionObserver[] = []
  targets: Element[] = []
  disconnected = false
  constructor(readonly callback: (entries: Array<{ isIntersecting: boolean; target: Element }>) => void) {
    FakeIntersectionObserver.all.push(this)
  }
  observe(target: Element) {
    this.targets.push(target)
  }
  disconnect() {
    this.disconnected = true
  }
  intersect() {
    this.callback(this.targets.map((target) => ({ isIntersecting: true, target })))
  }
}
Object.assign(browserWindow, { IntersectionObserver: FakeIntersectionObserver })

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => {
  server?.clear()
  FakeIntersectionObserver.all = []
})
afterEach(() => Live.stop())

const text = (selector: string) => document.querySelector(selector)?.textContent

async function open(): Promise<void> {
  await visit(`${server.url}/lazy`)
  Live.start()
  await Live.settled()
}

describe('lazy components', () => {
  test("lazy='on-load' ones load as the page starts, each in its own request; the others wait for their placeholder to show", async () => {
    await open()
    expect([text('#report-a'), text('#report-b'), text('#report-c')]).toEqual(['Loading…', 'Report b ready', 'Report c ready'])
    expect(server.updates).toHaveLength(2)
    expect(server.updates.map((update) => update.components.map((component) => component.calls.map((call) => call.method)))).toEqual([[['__lazyLoad']], [['__lazyLoad']]])
    expect(document.querySelector('[o\\:lazy-on-load]')).toBeNull()
  })

  test('a lazy component loads once its placeholder scrolls into view, then stops watching it', async () => {
    await open()
    server.clear()
    const observer = FakeIntersectionObserver.all.find((candidate) => candidate.targets.some((target) => target.id === 'report-a'))!
    observer.intersect()
    await Live.settled()
    expect(text('#report-a')).toBe('Report a ready')
    expect(observer.disconnected).toBe(true)
    expect(server.updates).toHaveLength(1)
    expect(document.querySelector('[o\\:lazy]')).toBeNull()
  })

  test('the parent re-renders around its loaded children, and a loaded child takes actions like any other', async () => {
    await open()
    ;(document.querySelector('#refresh') as HTMLElement).click()
    await Live.settled()
    expect([text('#refreshes'), text('#report-b')]).toEqual(['1', 'Report b ready'])
    server.clear()
    const b = Live.all().find((component) => component.get('name') === 'b')!
    await b.call('$refresh')
    expect(server.updates.at(-1)!.components[0]!.calls).toEqual([{ method: '$refresh', params: [] }])
  })

  test("a placeholder doesn't hear events before it loads: its mount() builds its state", async () => {
    await open()
    server.clear()
    const a = Live.all().find((component) => component.el.id === 'report-a')!
    Live.dispatch('report-ping')
    await Live.settled()
    const sent = server.updates.flatMap((update) => update.components)
    expect(sent.map((component) => (JSON.parse(component.snapshot) as { memo: { id: string } }).memo.id)).not.toContain(a.id)
    expect(sent.map((component) => component.calls[0]!.method)).toEqual(['__dispatch', '__dispatch'])
    expect(text('#report-a')).toBe('Loading…')
    expect(Live.all().filter((component) => component.get('pings') === 1)).toHaveLength(2)
  })

  test('a call queued on a placeholder in the tick it starts loading goes out after the load, in a request of its own', async () => {
    await visit(`${server.url}/lazy`)
    Live.start()
    const b = Live.all().find((component) => component.el.id === 'report-b')!
    const bumped = b.call('bump')
    await bumped
    await Live.settled()
    expect(text('#report-b')).toBe('Report b ready')
    expect(b.get('bumps')).toBe(1)
    const calls = server.updates.map((update) => update.components.map((component) => component.calls.map((call) => call.method)))
    expect(calls).toHaveLength(3)
    expect(calls.slice(0, 2)).toEqual([[['__lazyLoad']], [['__lazyLoad']]])
    expect(calls[2]).toEqual([['bump']])
  })
})
