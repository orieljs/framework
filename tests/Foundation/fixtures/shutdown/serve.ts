// The skeleton's public/index.ts: serve the app until SIGTERM or SIGINT.
import { serve } from '@orieljs/framework'
import { createApp } from './app'

await serve(await createApp(), {
  port: Number(process.env.SHUTDOWN_PORT ?? 8911),
  publicPath: false,
  onListen: (server) => console.log(`Listening on ${server.url}`),
})
