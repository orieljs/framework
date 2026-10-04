import { join } from 'node:path'
import { Application, defaultProviders } from '@orieljs/framework'
import type { LiveSnapshot } from '@orieljs/framework/contracts'
import { LiveServiceProvider } from '@orieljs/live'
import { TestCase, type TestResponse } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect } from 'vitest'

export const FIXTURE = join(import.meta.dirname, '..', 'fixtures', 'app')

/** The fixture app: every framework provider plus Live (until it is a default provider). */
export class LiveTest extends TestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication() {
    const live = defaultProviders().includes(LiveServiceProvider) ? [] : [LiveServiceProvider]
    return Application.configure({ basePath: FIXTURE }).withRouting({ web: 'routes/web.ts' }).withProviders(live).create()
  }
}

const UNESCAPE: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'" }

/** Every o:snapshot in `html`, decoded, in document order. */
export function snapshotsOf(html: string): LiveSnapshot[] {
  return [...html.matchAll(/o:snapshot="([^"]*)"/g)].map((match) => JSON.parse(match[1]!.replace(/&(amp|lt|gt|quot|#039);/g, (entity) => UNESCAPE[entity]!)) as LiveSnapshot)
}

export function snapshotOf(html: string): LiveSnapshot {
  const [snapshot] = snapshotsOf(html)
  expect(snapshot).toBeDefined()
  return snapshot!
}

export interface UpdateComponent {
  snapshot: string | LiveSnapshot
  updates?: Record<string, unknown>
  calls?: Array<{ method: string; params?: unknown[] }>
}

/** POSTs one update request the way the client runtime does. */
export function postUpdate(t: TestCase, ...components: UpdateComponent[]): Promise<TestResponse> {
  const body = {
    components: components.map(({ snapshot, updates = {}, calls = [] }) => ({
      snapshot: typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot),
      updates,
      calls: calls.map(({ method, params = [] }) => ({ method, params })),
    })),
  }
  return t.postJson('/oriel/live/update', body, { 'X-Oriel-Live': 'true' })
}
