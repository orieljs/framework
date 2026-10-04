import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build, type Rolldown } from 'vite'
import { expect, test } from 'vitest'

const entry = join(import.meta.dirname, '../../src/Oriel/LiveClient/index.ts')

test('the client runtime, morphdom included, is under 15 KB gzipped', async () => {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, minify: true, lib: { entry, formats: ['es'], fileName: 'live' } },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput
  const chunks = [output].flat().flatMap((result) => result.output.filter((item) => item.type === 'chunk'))
  const code = chunks.map((chunk) => (chunk as Rolldown.OutputChunk).code).join('\n')
  // morphdom is bundled, not left as an import.
  expect(code).not.toMatch(/from\s*["']morphdom["']/)
  const size = gzipSync(code).length
  expect(size).toBeLessThan(15 * 1024)
}, 60_000)
