import { join } from 'node:path'
import type { Rolldown } from 'vite'

const entry = join(import.meta.dirname, '../../src/Oriel/LiveClient/index.ts')
let bundle: Promise<string> | undefined

/** The Live client as one ES module, morphdom inside, for the browser story's page. Built once per test file. */
export function liveClientBundle(): Promise<string> {
  return (bundle ??= build())
}

async function build(): Promise<string> {
  // Imported here, not at the top: every test of this app loads the routes, and only the browser story needs Vite.
  const vite = await import('vite')
  const output = (await vite.build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry, formats: ['es'], fileName: 'live' } },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput
  const chunks = [output].flat().flatMap((result) => result.output.filter((item) => item.type === 'chunk'))
  return chunks.map((chunk) => (chunk as Rolldown.OutputChunk).code).join('\n')
}
