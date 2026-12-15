import type { Application } from '@orieljs/contracts'
import { exitOnSignals } from '../../src/Oriel/Http/server/types'
import { afterEach, expect, test, vi } from 'vitest'

const events = vi.hoisted<string[]>(() => [])
vi.mock('@orieljs/support', async (original) => ({
  ...(await original<typeof import('@orieljs/support')>()),
  endProcess: (code: number) => void events.push(`end:${code}`),
}))

afterEach(() => void events.splice(0))

test('SIGTERM closes the server, then shuts the app down, then ends the process with 0; the listeners go once the server closes', async () => {
  let markClosed!: () => void
  const closed = new Promise<void>((resolve) => (markClosed = resolve))
  const app = { shutdown: async () => void events.push('shutdown') } as unknown as Application
  const before = process.listenerCount('SIGTERM')

  exitOnSignals(async () => void events.push('close'), closed, app)
  expect(process.listenerCount('SIGTERM')).toBe(before + 1)
  process.emit('SIGTERM', 'SIGTERM')
  await vi.waitFor(() => expect(events).toEqual(['close', 'shutdown', 'end:0']))

  markClosed()
  await closed
  await Promise.resolve()
  expect(process.listenerCount('SIGTERM')).toBe(before)
})
