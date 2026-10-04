import { join } from 'node:path'
import { Application, serve, type RunningServer } from '@orieljs/framework'
import type { HttpRequest, Middleware, Next } from '@orieljs/framework/contracts'
import { LiveServiceProvider } from '@orieljs/live'

export const LIVE_CLIENT_APP = join(import.meta.dirname, 'app')

/** The body of one update request, as the server received it. */
export interface RecordedUpdate {
  headers: Record<string, string>
  components: Array<{ snapshot: string; updates: Record<string, unknown>; calls: Array<{ method: string; params: unknown[] }> }>
}

const updates: RecordedUpdate[] = []

/** Global middleware recording every Live update request. */
class RecordUpdates implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    const content = (request as unknown as { content(): string }).content()
    if (request.path() === 'oriel/live/update' && content !== '') {
      const body = JSON.parse(content) as Omit<RecordedUpdate, 'headers'>
      updates.push({ headers: Object.fromEntries(request.raw.headers.entries()), components: body.components })
    }
    return next(request)
  }
}

export interface LiveServer {
  readonly url: string
  /** Update requests since the last clear(), oldest first. */
  readonly updates: RecordedUpdate[]
  clear(): void
  close(): Promise<void>
}

/** The fixture app on a free port: real HTTP, sessions, CSRF and the Live endpoint. */
export async function startLiveServer(): Promise<LiveServer> {
  const app = await Application.configure({ basePath: LIVE_CLIENT_APP })
    .withRouting({ web: 'routes/web.ts' })
    .withMiddleware((middleware) => void middleware.prepend(RecordUpdates))
    .withProviders([LiveServiceProvider])
    .create()
  const server: RunningServer = await serve(app, { port: 0, hostname: '127.0.0.1', signals: false, publicPath: false, onListen: () => undefined })
  return {
    url: server.url,
    updates,
    clear: () => void updates.splice(0),
    close: async () => {
      await server.close()
      await app.terminate()
    },
  }
}
