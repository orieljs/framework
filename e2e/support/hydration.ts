import type { Page } from '@playwright/test'

/**
 * Opens `url` and reports how many of the server-rendered elements under `root` are still in the document after the
 * client has hydrated. Every element is tagged before the first script runs; hydration that adopts the server's DOM
 * keeps them all, while a client re-render replaces them (production Vue, Svelte and Solid builds don't log
 * mismatches, so this is the only signal there).
 */
export async function gotoAndCheckHydration(page: Page, url: string, root = '#app'): Promise<{ total: number; kept: number }> {
  await page.route(/\.m?js(\?.*)?$/, async (route) => {
    if (route.request().resourceType() === 'script') {
      await page
        .evaluate((selector) => document.querySelectorAll(`${selector} *`).forEach((element) => ((element as unknown as { __ssr: boolean }).__ssr = true)), root)
        .catch(() => {})
    }
    await route.continue()
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  return page.evaluate((selector) => {
    const all = [...document.querySelectorAll(`${selector} *`)]
    return { total: all.length, kept: all.filter((element) => (element as unknown as { __ssr?: boolean }).__ssr).length }
  }, root)
}
