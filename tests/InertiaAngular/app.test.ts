// First: the browser globals (window, document, events) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
// Angular's own packages ship partial declarations: @angular/compiler links them at runtime under Vitest.
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, ErrorHandler, inject, input, provideZonelessChangeDetection, runInInjectionContext, type ApplicationRef, type OnDestroy } from '@angular/core'
import { createApplication, Title } from '@angular/platform-browser'
import { router } from '@inertiajs/core'
import { createInertiaApp, INERTIA_PAGE, usePage } from '@orieljs/inertia-angular'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { waitFor } from '../InertiaClient/conformance/suite'
import { makePage, nextNavigate, stop, text, writePageScript } from './helpers'

const created: string[] = []
const destroyed: string[] = []

@Component({
  selector: 'test-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-page="Home" id="greeting">{{ greeting() }} {{ count() }}</p>`,
})
class HomePage implements OnDestroy {
  readonly greeting = input.required<string>()
  readonly count = input(0)
  constructor() {
    created.push('Home')
  }
  ngOnDestroy(): void {
    destroyed.push('Home')
  }
}

@Component({
  selector: 'test-other',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-page="Other" id="component">{{ page().component }}</p><p id="flash">{{ page().flash['saved'] }}</p>`,
})
class OtherPage {
  readonly page = usePage()
}

@Component({
  selector: 'test-broken',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-page="Broken">{{ explode() }}</p>`,
})
class BrokenPage {
  explode(): string {
    throw new Error('The template broke')
  }
}

@Component({
  selector: 'test-titled',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-page="Titled">Posts</p>`,
})
class TitledPage {
  constructor() {
    inject(Title).setTitle('Posts')
  }
}

const pages = { Home: HomePage, Other: OtherPage, Broken: BrokenPage, Titled: TitledPage }
const resolve = (name: string) => pages[name as keyof typeof pages]

let app: ApplicationRef | undefined
afterEach(() => {
  stop(app)
  app = undefined
  created.length = 0
  destroyed.length = 0
  vi.restoreAllMocks()
})

async function start(component: string, props: Record<string, unknown>): Promise<ApplicationRef> {
  writePageScript(makePage(component, props))
  const navigated = nextNavigate()
  app = await createInertiaApp({ resolve, progress: false })
  await navigated
  await app.whenStable()
  return app
}

describe('createInertiaApp', () => {
  test('renders the first page from the page script into #app, passing the props its inputs declare', async () => {
    const errors = vi.spyOn(console, 'error')
    await start('Home', { greeting: 'Hello', count: 2, notAnInput: true })
    expect(document.querySelector('#app [data-page="Home"]')).not.toBeNull()
    expect(text('#greeting')).toBe('Hello 2')
    expect(created).toEqual(['Home'])
    expect(errors.mock.calls.flat().filter((arg) => String(arg).includes('NG0303'))).toEqual([])
  })

  test('accepts a page module with a default export', async () => {
    writePageScript(makePage('Home', { greeting: 'Hi' }))
    const navigated = nextNavigate()
    app = await createInertiaApp({ resolve: async () => ({ default: HomePage }), progress: false })
    await navigated
    await app.whenStable()
    expect(text('#greeting')).toBe('Hi 0')
  })

  test('a visit to another page swaps the component and destroys the old one', async () => {
    await start('Home', { greeting: 'Hello' })
    router.push({ component: 'Other', url: '/other', props: {} })
    await waitFor(() => expect(text('#component')).toBe('Other'))
    expect(document.querySelector('[data-page="Home"]')).toBeNull()
    expect(destroyed).toEqual(['Home'])
  })

  test('the new page has rendered by the time the navigate event fires', async () => {
    await start('Home', { greeting: 'Hello' })
    const seen: Array<string | undefined> = []
    const off = router.on('navigate', () => {
      seen.push(text('#component'))
    })
    router.push({ component: 'Other', url: '/other', props: {} })
    await waitFor(() => expect(seen).toHaveLength(1))
    off()
    expect(seen).toEqual(['Other'])
  })

  test('a preserved visit to the same component keeps the instance and updates its inputs', async () => {
    await start('Home', { greeting: 'Hello', count: 1 })
    router.push({ component: 'Home', props: (props) => ({ ...props, count: 2 }), preserveState: true })
    await waitFor(() => expect(text('#greeting')).toBe('Hello 2'))
    expect(created).toEqual(['Home'])
    expect(destroyed).toEqual([])
  })

  test('a preserved visit without a prop clears its input on the kept instance', async () => {
    await start('Home', { greeting: 'Hello', count: 1 })
    router.push({ component: 'Home', props: { greeting: 'Hello' }, preserveState: true })
    await waitFor(() => expect(text('#greeting')).toBe('Hello'))
    expect(created).toEqual(['Home'])
    expect(destroyed).toEqual([])
  })

  test('a visit to the same component without preserveState creates a new instance', async () => {
    await start('Home', { greeting: 'Hello', count: 1 })
    router.push({ component: 'Home', props: (props) => ({ ...props, count: 5 }) })
    await waitFor(() => expect(text('#greeting')).toBe('Hello 5'))
    expect(created).toEqual(['Home', 'Home'])
    expect(destroyed).toEqual(['Home'])
  })

  test('fails clearly without a resolver or a page script', async () => {
    await expect(createInertiaApp()).rejects.toThrow('createInertiaApp() needs `resolve`')
    document.body.innerHTML = '<div id="app"></div>'
    await expect(createInertiaApp({ resolve })).rejects.toThrow('No Inertia page')
  })

  test('destroying the app removes the page', async () => {
    const started = await start('Home', { greeting: 'Hello' })
    started.destroy()
    app = undefined
    expect(destroyed).toEqual(['Home'])
    expect(document.querySelector('[data-page="Home"]')).toBeNull()
  })
})

describe('title', () => {
  test("formats every title set through Angular's Title service, as Inertia's title callback does", async () => {
    writePageScript(makePage('Titled'))
    const navigated = nextNavigate()
    app = await createInertiaApp({ resolve, progress: false, title: (title) => (title ? `${title} – Blog` : 'Blog') })
    await navigated
    await app.whenStable()
    expect(document.title).toBe('Posts – Blog')
    const title = app.injector.get(Title)
    title.setTitle('Drafts')
    expect([document.title, title.getTitle()]).toEqual(['Drafts – Blog', 'Drafts – Blog'])
    title.setTitle('')
    expect(document.title).toBe('Blog')
  })

  test('without it, a page title is set as given; an app provider of Title still wins', async () => {
    await start('Titled', {})
    expect(document.title).toBe('Posts')
    stop(app)
    writePageScript(makePage('Titled'))
    const navigated = nextNavigate()
    const own = { setTitle: (value: string) => void (document.title = `[${value}]`), getTitle: () => document.title }
    app = await createInertiaApp({ resolve, progress: false, title: (value) => `${value} – Blog`, providers: [{ provide: Title, useValue: own }] })
    await navigated
    expect(document.title).toBe('[Posts]')
  })
})

describe('usePage', () => {
  test('is a signal of the current page, flash data included', async () => {
    await start('Other', {})
    expect(text('#component')).toBe('Other')
    router.push({ component: 'Other', props: {}, flash: { saved: 'Yes' }, preserveState: true })
    await waitFor(() => expect(text('#flash')).toBe('Yes'))
  })

  test('the page signal is the INERTIA_PAGE provider, so page components can be tested with a plain signal', async () => {
    const started = await start('Other', {})
    expect(started.injector.get(INERTIA_PAGE)().component).toBe('Other')
  })

  test('throws outside an Inertia app', async () => {
    expect(() => usePage()).toThrow()
    const plain = await createApplication({ providers: [provideZonelessChangeDetection()] })
    app = plain
    expect(() => runInInjectionContext(plain.injector, () => usePage())).toThrow('usePage() needs an Inertia app')
  })
})

describe('errors', () => {
  test("a page whose template throws during a visit goes to Angular's ErrorHandler, and the visit completes", async () => {
    const reported: unknown[] = []
    writePageScript(makePage('Home', { greeting: 'Hello' }))
    const first = nextNavigate()
    app = await createInertiaApp({ resolve, progress: false, providers: [{ provide: ErrorHandler, useValue: { handleError: (error: unknown) => reported.push(error) } }] })
    await first
    const success = vi.fn()
    const navigated = nextNavigate()
    router.push({ component: 'Broken', url: '/broken', props: {}, onSuccess: success })
    await navigated
    await waitFor(() => expect(success).toHaveBeenCalled())
    expect(reported.map((error) => (error as Error).message)).toContain('The template broke')
  })
})
