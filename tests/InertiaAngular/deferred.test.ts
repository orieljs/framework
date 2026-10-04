// First: the browser globals (window, document, events) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, signal, type ApplicationRef, type Type } from '@angular/core'
import { router, type Page, type ReloadOptions } from '@inertiajs/core'
import { Deferred, INERTIA_PAGE, WhenVisible } from '@orieljs/inertia-angular'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { makePage, renderComponent, text } from './helpers'

@Component({
  selector: 'test-deferred',
  imports: [Deferred, WhenVisible],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p id="slow" *oDeferred="['slow', 'stats.total']; fallback: loading; let reloading">{{ reloading() ? 'reloading' : 'loaded' }}</p>
    <ng-template #loading><p id="loading">loading</p></ng-template>
    <ul id="comments" *oWhenVisible="'comments'; fallback: waiting; buffer: 50; let fetching">{{ fetching() }}</ul>
    <ng-template #waiting><p id="waiting">waiting</p></ng-template>
  `,
})
class DeferredPage {}

/** The params of the `always` page below, set by the test before it renders. */
let alwaysParams: ReloadOptions = {}

@Component({
  selector: 'test-always',
  imports: [WhenVisible],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ul id="feed" *oWhenVisible="'feed'; always: true; params: params; let fetching">{{ fetching() }}</ul>`,
})
class AlwaysPage {
  readonly params = alwaysParams
}

/** A stand-in for IntersectionObserver: tests decide when the element is visible. */
class FakeObserver {
  static instances: FakeObserver[] = []
  observed: Element[] = []
  disconnected = false
  constructor(
    readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void,
    readonly options: { rootMargin?: string },
  ) {
    FakeObserver.instances.push(this)
  }
  observe(element: Element) {
    this.observed.push(element)
  }
  disconnect() {
    this.disconnected = true
  }
  enter() {
    this.callback([{ isIntersecting: true }])
  }
}

const scope = globalThis as unknown as { IntersectionObserver: unknown }
const realObserver = scope.IntersectionObserver
let app: ApplicationRef | undefined

afterEach(() => {
  vi.restoreAllMocks()
  scope.IntersectionObserver = realObserver
  FakeObserver.instances = []
  app?.destroy()
  app = undefined
  document.body.innerHTML = ''
})

async function render(props: Record<string, unknown>, component: Type<unknown> = DeferredPage) {
  scope.IntersectionObserver = FakeObserver
  const page = signal<Page>(makePage('Deferred', props))
  app = (await renderComponent(component, [{ provide: INERTIA_PAGE, useValue: page }])).app
  return page
}

const withProps = (page: Page, props: Record<string, unknown>): Page => ({ ...page, props: { ...page.props, ...props } })

describe('oDeferred', () => {
  test('shows the fallback until every prop exists, then the template', async () => {
    const page = await render({})
    expect(text('#loading')).toBe('loading')
    expect(document.querySelector('#slow')).toBeNull()
    page.update((current) => withProps(current, { slow: 'yes' }))
    await app!.whenStable()
    expect(text('#loading')).toBe('loading')
    page.update((current) => withProps(current, { stats: { total: 3 } }))
    await app!.whenStable()
    expect(text('#slow')).toBe('loaded')
    expect(document.querySelector('#loading')).toBeNull()
  })

  test('reloading is true while a partial reload asks for its props again', async () => {
    await render({ slow: 'yes', stats: { total: 3 } })
    const visit = { url: new URL(window.location.href), preserveState: true, only: ['slow'], except: [] }
    document.dispatchEvent(new CustomEvent('inertia:start', { detail: { visit } }))
    await app!.whenStable()
    expect(text('#slow')).toBe('reloading')
    document.dispatchEvent(new CustomEvent('inertia:finish', { detail: { visit } }))
    await app!.whenStable()
    expect(text('#slow')).toBe('loaded')
  })
})

describe('oDeferred, more cases', () => {
  test('a rescued prop keeps the fallback even though its value is defined', async () => {
    const page = await render({ slow: 'yes', stats: { total: 3 } })
    expect(text('#slow')).toBe('loaded')
    page.update((current) => ({ ...current, rescuedProps: ['slow'] }))
    await app!.whenStable()
    expect(text('#loading')).toBe('loading')
    expect(document.querySelector('#slow')).toBeNull()
    page.update((current) => ({ ...current, rescuedProps: [] }))
    await app!.whenStable()
    expect(text('#slow')).toBe('loaded')
  })

  test('reloading stays false for a visit that does not ask for its props', async () => {
    await render({ slow: 'yes', stats: { total: 3 } })
    const visit = { url: new URL(window.location.href), preserveState: true, only: ['other'], except: [] }
    document.dispatchEvent(new CustomEvent('inertia:start', { detail: { visit } }))
    await app!.whenStable()
    expect(text('#slow')).toBe('loaded')
    document.dispatchEvent(new CustomEvent('inertia:finish', { detail: { visit } }))
    await app!.whenStable()
    expect(text('#slow')).toBe('loaded')
  })
})

describe('oWhenVisible', () => {
  test('reloads its props when it becomes visible, then shows the template', async () => {
    let options: ReloadOptions = {}
    const reload = vi.spyOn(router, 'reload').mockImplementation((visit) => void (options = visit ?? {}))
    const page = await render({})
    expect(text('#waiting')).toBe('waiting')
    const [observer] = FakeObserver.instances
    expect(observer!.options.rootMargin).toBe('50px')
    expect(observer!.observed[0]!.isConnected).toBe(true)
    expect(observer!.observed[0]!.nextElementSibling).toBe(document.querySelector('#waiting'))
    observer!.enter()
    expect(reload).toHaveBeenCalledWith(expect.objectContaining({ only: ['comments'], preserveErrors: true }))
    observer!.enter()
    expect(reload).toHaveBeenCalledTimes(1)
    page.update((current) => withProps(current, { comments: [] }))
    options.onFinish!({} as never)
    await app!.whenStable()
    expect(text('#comments')).toBe('false')
    expect(document.querySelector('#waiting')).toBeNull()
    expect(observer!.disconnected).toBe(true)
  })

  test('renders the template at once when the props are already there', async () => {
    await render({ comments: [] })
    expect(text('#comments')).toBe('false')
    expect(FakeObserver.instances).toEqual([])
  })

  test('with always it reloads every time it becomes visible and keeps observing', async () => {
    const onStart = vi.fn()
    const onFinish = vi.fn()
    alwaysParams = { onStart, onFinish }
    let options: ReloadOptions = {}
    const reload = vi.spyOn(router, 'reload').mockImplementation((visit) => void (options = visit ?? {}))
    const page = await render({ feed: [] }, AlwaysPage)
    expect(text('#feed')).toBe('false')
    const [observer] = FakeObserver.instances
    observer!.enter()
    expect(reload).toHaveBeenCalledTimes(1)
    const visit = { url: new URL(window.location.href) } as never
    options.onStart!(visit)
    await app!.whenStable()
    expect(text('#feed')).toBe('true')
    expect(onStart).toHaveBeenCalledWith(visit)
    page.update((current) => ({ ...current, props: { ...current.props, feed: ['fresh'] } }))
    options.onFinish!(visit)
    await app!.whenStable()
    expect(text('#feed')).toBe('false')
    expect(onFinish).toHaveBeenCalledWith(visit)
    expect(observer!.disconnected).toBe(false)
    observer!.enter()
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
