// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document } from './browser'
import { getInitialPageFromDOM, router, shouldIntercept, type Page, type VisitOptions } from '@inertiajs/core'
import { createForm, route, type LinkProps } from '@orieljs/inertia-client'
import type { HTMLElement } from 'happy-dom'
import type { ConformanceAdapter } from './suite'

/** Renders a page into `root`; the returned function updates it for a new page of the same component (preserveState). */
type Render = (root: HTMLElement, page: Page) => (page: Page) => void

/** A Link: intercepts plain left clicks and visits through the router (what every adapter's Link does). */
function link(label: string, testId: string, props: LinkProps): HTMLElement {
  const element = document.createElement(props.as ?? 'a')
  element.textContent = label
  element.setAttribute('data-testid', testId)
  if (element instanceof browserWindow.HTMLAnchorElement) element.href = props.href
  element.addEventListener('click', (event) => {
    if (element instanceof browserWindow.HTMLAnchorElement && !shouldIntercept(event as never)) return
    event.preventDefault()
    const options: VisitOptions = {
      method: props.method ?? 'get',
      data: props.data as VisitOptions['data'],
      replace: props.replace,
      preserveScroll: props.preserveScroll,
      preserveState: props.preserveState,
      only: props.only,
      except: props.except,
      headers: props.headers,
    }
    router.visit(props.href, options)
  })
  return element
}

function text(testId: string, value: unknown): HTMLElement {
  const element = document.createElement('span')
  element.setAttribute('data-testid', testId)
  element.textContent = value === undefined || value === null ? '' : String(value)
  return element
}

/** Sets the text of the [data-testid] elements from the page, so a preserved page shows new props. */
function binder(root: HTMLElement, fields: Record<string, (page: Page) => unknown>): (page: Page) => void {
  for (const testId of Object.keys(fields)) root.append(text(testId, undefined))
  const update = (page: Page) => {
    for (const [testId, read] of Object.entries(fields)) {
      const value = read(page)
      root.querySelector(`[data-testid="${testId}"]`)!.textContent = value === undefined || value === null ? '' : String(value)
    }
  }
  return update
}

/**
 * route() for the conformance app's names. They are registered at run time (defineRoutes) and are not in this
 * program's RouteList, which the committed page-type fixture augments.
 */
const url = route as unknown as (name: string, parameters?: Record<string, unknown>) => string

type HomeProps = { counter: number; stable: string; auth: { user: { name: string } } }
type OtherProps = { title: string; auth: { user: { name: string } } }

/** The fixture pages, in plain DOM: the reference implementation of the page contract in suite.ts. */
const pages: Record<string, Render> = {
  'Conformance/Home': (root, first) => {
    const update = binder(root, {
      counter: (page) => (page.props as unknown as HomeProps).counter,
      stable: (page) => (page.props as unknown as HomeProps).stable,
      user: (page) => (page.props as unknown as HomeProps).auth.user.name,
      flash: (page) => (page.flash as Record<string, unknown> | undefined)?.saved,
    })
    root.append(
      link('Other', 'link-other', { href: url('other') }),
      link('Reload counter', 'reload-counter', { href: url('home'), only: ['counter'], preserveState: true }),
      link('Deferred', 'link-deferred', { href: url('deferred') }),
      link('Update item', 'put-item', { href: url('items.update', { item: 1 }), method: 'put', as: 'button' }),
    )
    update(first)
    return update
  },
  'Conformance/Other': (root, first) => {
    const update = binder(root, { title: (page) => (page.props as unknown as OtherProps).title, user: (page) => (page.props as unknown as OtherProps).auth.user.name })
    root.append(link('Home', 'link-home', { href: url('home') }))
    update(first)
    return update
  },
  'Conformance/Deferred': (root, first) => {
    const update = binder(root, { slow: (page) => (page.props as unknown as { slow?: string }).slow ?? 'loading' })
    update(first)
    return update
  },
  'Conformance/Form': (root) => {
    const form = createForm({ title: '' })
    const input = document.createElement('input')
    input.name = 'title'
    input.addEventListener('input', () => form.setData('title', input.value))
    const error = text('error-title', '')
    const processing = text('processing', 'idle')
    const submit = document.createElement('button')
    submit.setAttribute('data-testid', 'submit')
    submit.textContent = 'Save'
    submit.addEventListener('click', () => form.post(url('form.store')))
    form.subscribe(() => {
      error.textContent = form.errors.title ?? ''
      processing.textContent = form.processing ? 'busy' : 'idle'
    })
    root.append(input, error, processing, submit)
    return () => undefined
  },
}

/** The reference adapter: @inertiajs/core's router driving plain DOM rendering. */
export const vanillaAdapter: ConformanceAdapter = {
  name: 'vanilla (reference)',
  async mount() {
    const element = document.getElementById('app')!
    const initialPage = getInitialPageFromDOM<Page>('app')!
    let current: { component: string; update: (page: Page) => void } | undefined
    // Like every adapter: a preserved visit to the same component keeps the page (and its form state).
    const swap = async ({ component, page, preserveState }: { component: unknown; page: Page; preserveState: boolean }) => {
      if (preserveState && current?.component === page.component) return current.update(page)
      element.replaceChildren()
      const container = document.createElement('main')
      container.setAttribute('data-page', page.component)
      element.append(container)
      current = { component: page.component, update: (component as Render)(container, page) }
    }
    router.init({
      initialPage,
      resolveComponent: (name) => pages[name] as never,
      swapComponent: swap as never,
    })
    await swap({ component: pages[initialPage.component], page: initialPage, preserveState: false })
  },
  async unmount() {
    router.cancelAll()
    document.getElementById('app')?.replaceChildren()
  },
}
