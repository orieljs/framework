import { spawn } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import type { Page } from '@inertiajs/core'

/** A TCP port nothing listens on right now (the OS picks it), so SSR servers in tests never collide. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

/** Resolves once GET {url}/health answers, as inertia:check-ssr asks it. */
export async function waitForHealth(url: string, timeout = 30_000): Promise<void> {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    if (await fetch(`${url}/health`).then((response) => response.ok, () => false)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`No SSR server answered at ${url} within ${timeout} ms.`)
}

/** POST {url}/render, as Inertia's HttpGateway does. */
export async function renderWith(url: string, page: Page): Promise<{ head: string[]; body: string }> {
  const response = await fetch(`${url}/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(page) })
  if (!response.ok) throw new Error(`SSR render failed (${response.status}): ${await response.text()}`)
  return (await response.json()) as { head: string[]; body: string }
}

export interface SsrProcess {
  readonly url: string
  render(page: Page): Promise<{ head: string[]; body: string }>
  close(): Promise<void>
}

/** Runs a built SSR bundle the way inertia:start-ssr does, on a free port passed as INERTIA_SSR_PORT. */
export async function startSsrBundle(bundle: string): Promise<SsrProcess> {
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, [bundle], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'production', INERTIA_SSR_PORT: String(port) } })
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  try {
    await waitForHealth(url)
  } catch (error) {
    child.kill()
    throw new Error(`${(error as Error).message}\n${output}`)
  }
  return {
    url,
    render: (page) => renderWith(url, page),
    async close() {
      child.kill()
      await exited
    },
  }
}
