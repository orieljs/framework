import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, expect, test, vi } from 'vitest'

const config = (file: string) => join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base/config', file)
const load = async (file: string) => ((await import(pathToFileURL(config(file)).href)) as { default: Record<string, unknown> }).default

afterAll(() => void vi.unstubAllEnvs())

// The config files import @orieljs/framework, whose source loads in a few seconds cold, more on a busy machine: 30 s.
test("a new app's numeric settings are numbers when .env sets them, as Laravel's config files cast them", { timeout: 30_000 }, async () => {
  // .env gives text, as an app's own .env does.
  for (const [name, value] of Object.entries({
    SESSION_LIFETIME: '90',
    BCRYPT_ROUNDS: '10',
    DB_PORT: '5433',
    REDIS_PORT: '6380',
    REDIS_DB: '2',
    REDIS_CACHE_DB: '3',
    MAIL_PORT: '1025',
    LOG_DAILY_DAYS: '7',
  })) vi.stubEnv(name, value)

  expect((await load('session.ts')).lifetime).toBe(90)
  expect(((await load('hashing.ts')).bcrypt as { rounds: unknown }).rounds).toBe(10)
  const database = await load('database.ts')
  const connections = database.connections as Record<string, { port?: unknown }>
  expect([connections.pgsql!.port, connections.mysql!.port]).toEqual([5433, 5433])
  const redis = database.redis as Record<string, { port: unknown; db: unknown }>
  expect([redis.default!.port, redis.default!.db, redis.cache!.port, redis.cache!.db]).toEqual([6380, 2, 6380, 3])
  expect(((await load('mail.ts')).mailers as Record<string, { port?: unknown }>).smtp!.port).toBe(1025)
  expect(((await load('logging.ts')).channels as Record<string, { days?: unknown }>).daily!.days).toBe(7)
})
