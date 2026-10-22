import { Window } from 'happy-dom'
import { afterAll, expect, test } from 'vitest'
import {
  getAppearance,
  initializeAppearance,
  onAppearanceChange,
} from '../../src/Oriel/CreateApp/templates/web/resources/js/appearance'

// The kits' appearance module reads the browser's globals when its functions run, not when it is imported.
const browser = new Window({ url: 'http://localhost/' })
Object.assign(globalThis, { window: browser, document: browser.document, localStorage: browser.localStorage })

afterAll(async () => {
  await browser.happyDOM.close()
  for (const name of ['window', 'document', 'localStorage']) Reflect.deleteProperty(globalThis, name)
})

test('a choice made in another tab is what getAppearance() returns when the switches hear of it', () => {
  initializeAppearance()
  browser.document.cookie = 'appearance=dark; path=/'
  // The other tab writes the cookie, then localStorage, but this tab can hear of the storage write while its copy of
  // the cookie still says dark. React's switch reads getAppearance() when it is told, so it has to say light.
  const seen: string[] = []
  const stop = onAppearanceChange(() => seen.push(getAppearance()))
  browser.dispatchEvent(new browser.StorageEvent('storage', { key: 'appearance', newValue: 'light' }))
  stop()

  expect(seen).toEqual(['light'])
  expect(browser.document.documentElement.classList.contains('dark')).toBe(false)
})
