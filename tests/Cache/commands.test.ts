import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CacheManager, ConfigRepository, ConsoleKernel as ConsoleKernelToken, type CacheRepository } from '@orieljs/contracts'
import { CacheServiceProvider } from '@orieljs/cache'
import { BufferedConsoleOutput, Kernel, QueuedConsoleInput } from '@orieljs/console'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { afterEach, describe, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function setup() {
  const path = mkdtempSync(join(tmpdir(), 'oriel-cache-commands-'))
  dirs.push(path)
  const app = new Application(path)
  app.instance(ConfigRepository, new Repository({ cache: { default: 'array', stores: { array: { driver: 'array' }, file: { driver: 'file', path }, broken: { driver: 'broken' } } } }))
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  app.instance(ConsoleKernelToken, kernel)
  await app.register(CacheServiceProvider)
  await app.boot()
  const cache = app.make(CacheManager)
  cache.extend('broken', () => ({ flush: async () => false }) as unknown as CacheRepository)
  const run = async (...argv: string[]) => {
    const before = output.combined.length
    const code = await kernel.handle(argv)
    return { code, text: output.combined.slice(before) }
  }
  return { cache, kernel, run }
}

describe('cache:clear and cache:forget', () => {
  test('cache:clear flushes the default store and says so', async () => {
    const { cache, run } = await setup()
    await cache.put('a', 1)
    expect(await run('cache:clear')).toEqual({ code: 0, text: 'Application cache cleared successfully.\n' })
    expect(await cache.has('a')).toBe(false)
  })

  test('cache:clear file flushes that store only', async () => {
    const { cache, run } = await setup()
    await cache.put('kept', 1)
    await cache.store('file').put('gone', 2)
    expect((await run('cache:clear', 'file')).code).toBe(0)
    expect([await cache.has('kept'), await cache.store('file').has('gone')]).toEqual([true, false])
  })

  test('cache:forget removes one key from the default store, or the named one', async () => {
    const { cache, run } = await setup()
    await cache.put('a', 1)
    await cache.put('b', 2)
    await cache.store('file').put('c', 3)
    expect(await run('cache:forget', 'a')).toEqual({ code: 0, text: 'The [a] key has been removed from the cache.\n' })
    expect((await run('cache:forget', 'c', 'file')).code).toBe(0)
    expect([await cache.has('a'), await cache.has('b'), await cache.store('file').has('c')]).toEqual([false, true, false])
  })

  test('an unknown store fails with its error, exit 1', async () => {
    const { run } = await setup()
    const { code, text } = await run('cache:clear', 'nope')
    expect(code).toBe(1)
    expect(text).toContain('nope')
    expect(text.split('\n').filter(Boolean)).toHaveLength(1)
  })

  test("a flush that fails prints Laravel's message, exit 1", async () => {
    const { run } = await setup()
    expect(await run('cache:clear', 'broken')).toEqual({ code: 1, text: 'Failed to clear cache. Make sure you have the appropriate permissions.\n' })
  })

  test('the provider registers both when a ConsoleKernel is bound', async () => {
    const { kernel } = await setup()
    expect(kernel.all()['cache:clear']?.description).toBe('Flush the application cache')
    expect(kernel.all()['cache:forget']?.description).toBe('Remove an item from the cache')
  })
})
