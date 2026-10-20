import { createServer, type AddressInfo, type Server } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import { claimPort, listenFailure } from '../../../src/Oriel/Http/watch/port'

describe('claimPort', () => {
  const servers: Server[] = []
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))))
  })

  test('0 gives a free port, which is free again afterwards', async () => {
    const port = await claimPort('127.0.0.1', 0)
    expect(port).toBeGreaterThan(0)
    expect(await claimPort('127.0.0.1', port)).toBe(port)
  })

  test('a port in use fails with EADDRINUSE, and the message is the PHP server\'s that Laravel shows', async () => {
    const taken = createServer()
    servers.push(taken)
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve))
    const { port } = taken.address() as AddressInfo
    const error = await claimPort('127.0.0.1', port).catch((caught: unknown) => caught)
    expect((error as NodeJS.ErrnoException).code).toBe('EADDRINUSE')
    expect(listenFailure('127.0.0.1', port, error)).toBe(`Failed to listen on 127.0.0.1:${port} (reason: Address already in use)`)
  })

  test('a port out of range fails too', async () => {
    const error = await claimPort('127.0.0.1', 70000).catch((caught: unknown) => caught)
    expect(listenFailure('127.0.0.1', 70000, error)).toMatch(/^Failed to listen on 127\.0\.0\.1:70000 \(reason: .+\)$/)
  })

  test('the messages name an IPv6 host in brackets, and the usual reasons in words', () => {
    const error = (code: string) => Object.assign(new Error(`listen ${code}`), { code })
    expect(listenFailure('::1', 8000, error('EADDRINUSE'))).toBe('Failed to listen on [::1]:8000 (reason: Address already in use)')
    expect(listenFailure('0.0.0.0', 80, error('EACCES'))).toBe('Failed to listen on 0.0.0.0:80 (reason: Permission denied)')
    expect(listenFailure('10.9.9.9', 8000, error('EADDRNOTAVAIL'))).toBe("Failed to listen on 10.9.9.9:8000 (reason: Can't assign requested address)")
  })
})
