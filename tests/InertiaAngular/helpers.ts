import '../InertiaClient/conformance/browser'
import { createComponent, provideZonelessChangeDetection, type ApplicationRef, type ComponentRef, type Provider, type Type } from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { router, type Page } from '@inertiajs/core'

/** A page object like the server's, with the given component and props. */
export function makePage(component: string, props: Record<string, unknown> = {}): Page {
  return { component, props: { errors: {}, ...props }, url: '/', version: null, flash: {}, rescuedProps: [], rememberedState: {} } as Page
}

/** Writes the first-visit HTML: the page script and the empty #app element. */
export function writePageScript(page: Page): void {
  document.body.innerHTML = `<script data-page="app" type="application/json">${JSON.stringify(page)}</script><div id="app"></div>`
}

/** Resolves once the router has taken the next page (the initial visit, or a client-side visit). */
export function nextNavigate(): Promise<void> {
  return new Promise((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
}

/** Destroys the app and cancels whatever the router still has in flight. */
export function stop(app: ApplicationRef | undefined): void {
  router.cancelAll()
  app?.destroy()
  document.body.innerHTML = ''
}

export const text = (selector: string): string | undefined => document.querySelector(selector)?.textContent?.trim()

/** Renders one standalone component on a new element in <body>, in its own zoneless application. */
export async function renderComponent<T>(type: Type<T>, providers: Provider[] = []): Promise<{ app: ApplicationRef; ref: ComponentRef<T>; host: HTMLElement }> {
  const host = document.createElement('div')
  document.body.append(host)
  const app = await createApplication({ providers: [provideZonelessChangeDetection(), ...providers] })
  const ref = createComponent(type, { environmentInjector: app.injector, hostElement: host })
  app.attachView(ref.hostView)
  await app.whenStable()
  return { app, ref, host }
}
