// First: the browser globals must exist before @inertiajs/core loads.
import { document, visit } from '../InertiaClient/conformance/browser'
import type { Page } from '@inertiajs/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { createInertiaApp, router, usePage, type PageComponent, type PageModule } from '@orieljs/inertia-solid'
import { createRoot, createSignal, type JSX } from 'solid-js'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

function Layout(props: { children?: JSX.Element }) {
  const [clicks, setClicks] = createSignal(0)
  return (
    <section data-testid="layout">
      <button data-testid="layout-clicks" onClick={() => setClicks(clicks() + 1)}>{clicks()}</button>
      {props.children}
    </section>
  )
}

function Counter() {
  const page = usePage()
  return <span data-testid="counter">{String((page.props as Record<string, unknown>).counter)}</span>
}

const Home: PageComponent = () => {
  const [clicks, setClicks] = createSignal(0)
  return (
    <main data-page="Conformance/Home">
      <Counter />
      <button data-testid="page-clicks" onClick={() => setClicks(clicks() + 1)}>{clicks()}</button>
    </main>
  )
}
Home.layout = Layout

const Other = (props: { title: string }) => <main data-page="Conformance/Other"><span data-testid="title">{props.title}</span></main>
const Deferred = () => <main data-page="Conformance/Deferred" />

// The fixture server has no page with a top-level `id` prop or nested props that change, so these two are reached
// with client-side visits (router.push), which hand the app pages of the test's own making.
function Profile(props: { name: string }) {
  const [clicks, setClicks] = createSignal(0)
  return (
    <main data-page="Conformance/Profile">
      <span data-testid="name">{props.name}</span>
      <button data-testid="profile-clicks" onClick={() => setClicks(clicks() + 1)}>{clicks()}</button>
    </main>
  )
}

function MemberLayout(props: { name: string; children?: JSX.Element }) {
  return (
    <section data-testid="member-layout">
      <i data-testid="layout-name">{props.name}</i>
      {props.children}
    </section>
  )
}

const Member: PageComponent = (props: { name: string }) => <Profile name={props.name} />
Member.layout = MemberLayout

// Home sets its layout on the component, Other through its module's `layout` export.
const pages = {
  'Conformance/Home': Home,
  'Conformance/Other': { default: Other, layout: Layout },
  'Conformance/Deferred': Deferred,
  'Conformance/Profile': Profile,
  'Conformance/Member': Member,
}

let server: ConformanceServer
let unmount: (() => void) | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})

afterAll(async () => {
  await server.close()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
})

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent
const click = (testId: string) => (document.querySelector(`[data-testid="${testId}"]`) as unknown as { click(): void }).click()

async function open(path: string) {
  await visit(`${server.url}${path}`)
  unmount = await mountApp(pages)
}

test('a layout shared by two pages persists across visits, with its state', async () => {
  await open('/')
  click('layout-clicks')
  const layout = document.querySelector('[data-testid="layout"]')
  router.visit('/other')
  await waitFor(() => expect(text('title')).toBe('Other page'))
  expect(document.querySelector('[data-testid="layout"]')).toBe(layout)
  expect(text('layout-clicks')).toBe('1')
  router.visit('/deferred')
  await waitFor(() => expect(document.querySelector('[data-page="Conformance/Deferred"]')).not.toBeNull())
  expect(document.querySelector('[data-testid="layout"]')).toBeNull()
})

test('a preserved visit keeps the page and its state; a plain visit remounts it', async () => {
  await open('/')
  const counter = Number(text('counter'))
  click('page-clicks')
  router.reload({ only: ['counter'] })
  await waitFor(() => expect(text('counter')).toBe(String(counter + 1)))
  expect(text('page-clicks')).toBe('1')
  router.visit('/')
  await waitFor(() => expect(text('counter')).toBe(String(counter + 2)))
  expect(text('page-clicks')).toBe('0')
})

test("visits never change core's page objects (its history and prefetch cache keep them)", async () => {
  await visit(`${server.url}/`)
  const seen: Page[] = []
  const off = router.on('navigate', (event) => void seen.push(event.detail.page))
  try {
    unmount = await mountApp(pages)
    const first = seen[0]!
    const counter = first.props.counter
    router.reload({ only: ['counter'] })
    await waitFor(() => expect(text('counter')).toBe(String(Number(counter) + 1)))
    expect(first.props.counter).toBe(counter)
  } finally {
    off()
  }
})

test("later visits never change the page objects of earlier ones, whatever nested props they bring", async () => {
  await visit(`${server.url}/`)
  const seen: { page: Page; copy: Page }[] = []
  const off = router.on('navigate', (event) => void seen.push({ page: event.detail.page, copy: structuredClone(event.detail.page) }))
  try {
    unmount = await mountApp(pages)
    // `user` is new on the first visit (the store would take core's object as it is), then changes in place.
    const users = [{ name: 'a', tags: ['x'] }, { name: 'b', tags: ['x', 'y'] }, { name: 'c', tags: [] }]
    for (const [index, user] of users.entries()) {
      router.push({ component: 'Conformance/Profile', url: `/profile/${index}`, props: { name: user.name, user } })
      await waitFor(() => expect(text('name')).toBe(user.name))
    }
    expect(seen).toHaveLength(users.length + 1)
    for (const { page, copy } of seen) expect(page).toEqual(copy)
  } finally {
    off()
  }
})

test('a preserved visit shows the new props when the top-level id changes', async () => {
  await open('/')
  router.push({ component: 'Conformance/Profile', url: '/profile/1', props: { id: 1, name: 'one' } })
  await waitFor(() => expect(text('name')).toBe('one'))
  click('profile-clicks')
  // Another id: the store replaces the props object instead of merging into it.
  router.push({ component: 'Conformance/Profile', url: '/profile/2', props: { id: 2, name: 'two' }, preserveState: true })
  await waitFor(() => expect(text('name')).toBe('two'))
  expect(text('profile-clicks')).toBe('1')
})

test('a persistent layout shows the new props when the top-level id changes', async () => {
  await open('/')
  router.push({ component: 'Conformance/Member', url: '/members/1', props: { id: 1, name: 'one' } })
  await waitFor(() => expect(text('layout-name')).toBe('one'))
  const layout = document.querySelector('[data-testid="member-layout"]')
  router.push({ component: 'Conformance/Member', url: '/members/2', props: { id: 2, name: 'two' } })
  await waitFor(() => expect(text('name')).toBe('two'))
  expect(document.querySelector('[data-testid="member-layout"]')).toBe(layout)
  expect(text('layout-name')).toBe('two')
})

test('usePage() outside the app throws', () => {
  expect(() => createRoot(() => usePage())).toThrow('usePage() must be called inside a component rendered by createInertiaApp().')
})

test('createInertiaApp() without options asks for a resolver', async () => {
  await expect(createInertiaApp()).rejects.toThrow('createInertiaApp() needs a `resolve` function (or `pages` with @inertiajs/vite).')
})

test('a resolver that finds no page names the page', async () => {
  await visit(`${server.url}/`)
  for (const nothing of [undefined, null]) {
    const app = createInertiaApp({ resolve: () => nothing as unknown as PageModule, progress: false })
    await expect(app).rejects.toThrow('The page [Conformance/Home] did not resolve to a Solid component.')
  }
})
