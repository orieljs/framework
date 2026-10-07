import { env } from '@orieljs/framework'

export default {
  ssr: { enabled: env('INERTIA_SSR_ENABLED', true), url: env('INERTIA_SSR_URL', 'http://127.0.0.1:13714') },
  history: { encrypt: env('INERTIA_ENCRYPT_HISTORY', false) },
}
