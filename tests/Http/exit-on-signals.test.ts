import type { Application } from '@orieljs/contracts'
import { exitOnSignals } from '../../src/Oriel/Http/server/types'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => vi.restoreAllMocks())

test('SIGTERM closes the server, then shuts the app down, then exits 0; the listeners go once the server closes', async () => {
  const events: string[] = []
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => void events.push(`exit:${code}`)) as never)
  let markClosed!: () => void
  const closed = new Promise<void>((resolve) => (markClosed = resolve))
  const app = { shutdown: async () => void events.push('shutdown') } as unknown as Application
  const before = process.listenerCount('SIGTERM')

  exitOnSignals(async () => void events.push('close'), closed, app)
  expect(process.listenerCount('SIGTERM')).toBe(before + 1)
  process.emit('SIGTERM', 'SIGTERM')
  await vi.waitFor(() => expect(events).toEqual(['close', 'shutdown', 'exit:0']))

  markClosed()
  await closed
  await Promise.resolve()
  expect(process.listenerCount('SIGTERM')).toBe(before)
})
