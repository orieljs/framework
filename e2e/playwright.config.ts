import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

export interface KitEntry {
  flag: string
  port: number
  /** The kit's SSR server port: the specs also check that hydration keeps the server's DOM. */
  ssrPort?: number
  spec: 'auth' | 'api'
}

/** A name for 127.0.0.1 that isn't localhost: http there is not a secure context (no crypto.subtle, no clipboard). */
export const LAN_HOST = 'oriel-lan.test'

export const kits = JSON.parse(readFileSync(join(import.meta.dirname, 'kits.json'), 'utf8')) as Record<string, KitEntry>

/** Where e2e/run.mjs generated the apps (the specs read each app's storage/logs/mail.log). */
const work = process.env.ORIEL_E2E_WORK ?? join(import.meta.dirname, '../.e2e-work')

/** One project per starter kit. e2e/run.mjs generates, serves and stops each app: run `pnpm e2e`, not this alone. */
export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `playwright-report/${process.env.ORIEL_E2E_KIT ?? 'all'}` }]],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: Object.entries(kits).map(([name, kit]) => ({
    name,
    // The browser kits run the auth flow and two-factor; the API kit its own spec.
    testMatch: kit.spec === 'auth' ? ['auth.spec.ts', 'two-factor.spec.ts'] : `${kit.spec}.spec.ts`,
    use: {
      baseURL: `http://127.0.0.1:${kit.port}`,
      browserName: 'chromium' as const,
      launchOptions: { args: [`--host-resolver-rules=MAP ${LAN_HOST} 127.0.0.1`] },
    },
    metadata: { kit: name, dir: join(work, name), ssr: kit.ssrPort !== undefined, lanURL: `http://${LAN_HOST}:${kit.port}` },
  })),
})
