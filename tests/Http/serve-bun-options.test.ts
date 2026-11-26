import type { Application } from '@orieljs/contracts'
import { afterEach, expect, test } from 'vitest'
import { serveBun } from '../../src/Oriel/Http/server/bun'

const bunGlobal = globalThis as { Bun?: unknown }
const before = bunGlobal.Bun

afterEach(() => {
  bunGlobal.Bun = before
})

// On Bun the real global stands in for the fake; checked by hand on Bun 1.4 with a 12-second route.
test.skipIf((process.versions as { bun?: string }).bun !== undefined)('serveBun() sets idleTimeout to 255, so a request over ten seconds is answered', async () => {
  let given: Record<string, unknown> | undefined
  bunGlobal.Bun = {
    serve(options: Record<string, unknown>) {
      given = options
      return { port: 8123, stop: () => undefined, requestIP: () => null }
    },
  }
  const server = await serveBun({} as Application, { port: 8123, hostname: '127.0.0.1', signals: false, shutdownTimeout: 10, keepAliveTimeout: 65, requestTimeout: 300 })
  expect(given?.idleTimeout).toBe(255)
  await server.close()
})

test.skipIf((process.versions as { bun?: string }).bun !== undefined)('serveBun() takes idleTimeout from requestTimeout, capped at 255; 0 is none', async () => {
  const given: unknown[] = []
  bunGlobal.Bun = {
    serve(options: Record<string, unknown>) {
      given.push(options.idleTimeout)
      return { port: 8123, stop: () => undefined, requestIP: () => null }
    },
  }
  for (const requestTimeout of [30, 300, 0]) {
    const server = await serveBun({} as Application, { port: 8123, hostname: '127.0.0.1', signals: false, shutdownTimeout: 10, keepAliveTimeout: 65, requestTimeout })
    await server.close()
  }
  expect(given).toEqual([30, 255, 0])
})
