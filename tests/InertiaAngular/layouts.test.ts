// First: the browser globals (window, document, events) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, input, signal, type ApplicationRef, type OnDestroy } from '@angular/core'
import { router } from '@inertiajs/core'
import { createInertiaApp, type LayoutComponent } from '@orieljs/inertia-angular'
import { afterEach, expect, test, vi } from 'vitest'
import { waitFor } from '../InertiaClient/conformance/suite'
import { makePage, nextNavigate, stop, text, writePageScript } from './helpers'

const log: string[] = []

@Component({
  selector: 'test-outer-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<header id="user">{{ user() }}</header><button id="clicks" (click)="clicks.set(clicks() + 1)">{{ clicks() }}</button><main id="outer"><ng-content /></main>`,
})
class OuterLayout implements OnDestroy {
  readonly user = input('')
  readonly clicks = signal(0)
  constructor() {
    log.push('+outer')
  }
  ngOnDestroy(): void {
    log.push('-outer')
  }
}

@Component({
  selector: 'test-inner-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section id="inner"><ng-content /></section>`,
})
class InnerLayout implements OnDestroy {
  constructor() {
    log.push('+inner')
  }
  ngOnDestroy(): void {
    log.push('-inner')
  }
}

@Component({ selector: 'test-one', template: `<p data-page="One">{{ title() }}</p>` })
class OnePage {
  static layout: LayoutComponent = OuterLayout
  readonly title = input('')
}

@Component({ selector: 'test-two', template: `<p data-page="Two">two</p>` })
class TwoPage {
  static layout = [OuterLayout, InnerLayout]
}

@Component({ selector: 'test-bare', template: `<p data-page="Bare">bare</p>` })
class BarePage {}

const pages = { One: OnePage, Two: TwoPage, Bare: BarePage }

let app: ApplicationRef | undefined
afterEach(() => {
  stop(app)
  app = undefined
  log.length = 0
  vi.restoreAllMocks()
})

async function start(component: string, props: Record<string, unknown> = {}): Promise<void> {
  writePageScript(makePage(component, props))
  const navigated = nextNavigate()
  app = await createInertiaApp({ resolve: (name) => pages[name as keyof typeof pages], progress: false })
  await navigated
  await app.whenStable()
}

const visit = (component: string, props: Record<string, unknown> = {}) => router.push({ component, url: `/${component}`, props })

test('a page renders inside its layout, which gets the page props its inputs declare', async () => {
  const errors = vi.spyOn(console, 'error')
  await start('One', { title: 'First', user: 'Ann' })
  expect(document.querySelector('#outer [data-page="One"]')).not.toBeNull()
  expect(text('#user')).toBe('Ann')
  expect(text('[data-page="One"]')).toBe('First')
  expect(errors.mock.calls.flat().filter((arg) => String(arg).includes('NG0303'))).toEqual([])
})

test('the layout instance and its state survive a visit to a page with the same layout', async () => {
  await start('One', { title: 'First', user: 'Ann' })
  document.querySelector<HTMLElement>('#clicks')!.click()
  await app!.whenStable()
  expect(text('#clicks')).toBe('1')
  visit('One', { title: 'Second', user: 'Bob' })
  await waitFor(() => expect(text('[data-page="One"]')).toBe('Second'))
  expect(text('#clicks')).toBe('1')
  expect(text('#user')).toBe('Bob')
  expect(log).toEqual(['+outer'])
})

test('a kept layout drops a prop the next page does not send', async () => {
  await start('One', { title: 'First' })
  visit('One', { title: 'Second', user: 'Bob' })
  await waitFor(() => expect(text('#user')).toBe('Bob'))
  visit('Two')
  await waitFor(() => expect(document.querySelector('#outer #inner [data-page="Two"]')).not.toBeNull())
  expect(text('#user')).toBe('')
  expect(log).toEqual(['+outer', '+inner'])
})

test('a preserved visit updates the page inside its layout', async () => {
  await start('One', { title: 'First' })
  router.push({ component: 'One', props: (props) => ({ ...props, title: 'Updated' }), preserveState: true })
  await waitFor(() => expect(text('[data-page="One"]')).toBe('Updated'))
  expect(log).toEqual(['+outer'])
})

test('nested layouts: only the layouts the next page does not share are replaced', async () => {
  await start('Two')
  expect(document.querySelector('#outer #inner [data-page="Two"]')).not.toBeNull()
  visit('One', { title: 'One' })
  await waitFor(() => expect(text('[data-page="One"]')).toBe('One'))
  expect(document.querySelector('#inner')).toBeNull()
  expect(document.querySelector('#outer [data-page="One"]')).not.toBeNull()
  visit('Two')
  await waitFor(() => expect(document.querySelector('#outer #inner [data-page="Two"]')).not.toBeNull())
  expect(log).toEqual(['+outer', '+inner', '-inner', '+inner'])
})

test('a page without a layout removes the layouts', async () => {
  await start('Two')
  visit('Bare')
  await waitFor(() => expect(text('[data-page="Bare"]')).toBe('bare'))
  expect(document.querySelector('#outer')).toBeNull()
  expect(log).toEqual(['+outer', '+inner', '-inner', '-outer'])
})
