import { createServer, type AddressInfo } from 'node:net'
import { displayHost } from '../server/types'

/**
 * Listens on the port, then lets it go: the port a server can listen on (a free one for 0). Rejects as listen() does
 * (EADDRINUSE, EACCES, a port out of range). `serve --watch` calls it once, so every restart serves on the same port.
 */
export function claimPort(hostname: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    try {
      server.listen({ port, host: hostname, exclusive: true }, () => {
        const { port: claimed } = server.address() as AddressInfo
        server.close(() => resolve(claimed))
      })
    } catch (error) {
      reject(error)
    }
  })
}

const REASONS: Record<string, string> = {
  EADDRINUSE: 'Address already in use',
  EACCES: 'Permission denied',
  EADDRNOTAVAIL: "Can't assign requested address",
}

/** PHP's built-in server's message, which Laravel's serve shows: `Failed to listen on 127.0.0.1:8000 (reason: Address already in use)`. */
export function listenFailure(hostname: string, port: number, error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException
  return `Failed to listen on ${displayHost(hostname)}:${port} (reason: ${(code !== undefined && REASONS[code]) || message})`
}
