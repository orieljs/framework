import { test as base, expect } from '@playwright/test'

/** Console text that means a rendering problem even at warning level (React, Vue and Svelte hydration messages). */
const BAD = /hydrat|did not match|mismatch|Expected server HTML|Warning:/i

/**
 * Chrome's console error for a 409 response. Inertia.location() answers an Inertia visit with 409 and
 * X-Inertia-Location (the client then loads that URL), so one such error per 409 carrying that header is expected.
 */
const CONFLICT = 'Failed to load resource: the server responded with a status of 409 (Conflict)'

/** The app under test, from the project's metadata (playwright.config.ts). */
export interface Kit {
  name: string
  /** The generated app's folder. */
  dir: string
  /** The kit renders on the server (React, Vue, Svelte, Solid). */
  ssr: boolean
}

/**
 * `test` with:
 * - `consoleGuard` (automatic): fails the test on any console error, any console message about hydration or
 *   mismatches, any uncaught page error and any 5xx response, so a kit can't pass with a broken page;
 * - `kit`: the app's name, folder and whether it renders on the server.
 */
export const test = base.extend<{ consoleGuard: string[]; kit: Kit }>({
  kit: async ({}, use, testInfo) => {
    const meta = testInfo.project.metadata as { kit: string; dir: string; ssr: boolean }
    await use({ name: meta.kit, dir: meta.dir, ssr: meta.ssr })
  },
  consoleGuard: [
    async ({ page }, use) => {
      const problems: string[] = []
      let conflicts = 0
      let locations = 0
      page.on('console', (message) => {
        const text = message.text()
        if (message.type() === 'error' && text === CONFLICT) conflicts++
        else if (message.type() === 'error' || BAD.test(text)) problems.push(`[console.${message.type()}] ${text}`)
      })
      page.on('pageerror', (error) => problems.push(`[pageerror] ${error.message}`))
      page.on('response', (response) => {
        if (response.status() === 409 && response.headers()['x-inertia-location'] !== undefined) locations++
        if (response.status() >= 500) problems.push(`[http ${response.status()}] ${response.url()}`)
      })
      await use(problems)
      for (let extra = conflicts - locations; extra > 0; extra--) problems.push(`[console.error] ${CONFLICT}`)
      expect(problems, 'console errors, page errors or 5xx responses').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
