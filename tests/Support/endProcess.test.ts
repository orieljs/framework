import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { runEntry } from '../Console/support/runtime'

const entry = join(import.meta.dirname, 'fixtures', 'end.ts')
// On Node 24 and later process.exit() can wait forever for a thread that waits for it (nodejs/node#67596).
const natural = process.versions.bun === undefined && Number(process.versions.node.split('.')[0]) >= 24

describe('endProcess()', { timeout: 60_000 }, () => {
  test.runIf(natural)('a process with nothing left to do ends by itself, with the code, and without process.exit()', async () => {
    for (const code of [0, 3]) {
      const { status, stdout } = await runEntry(entry, [String(code)])
      expect(stdout).toBe(`exit ${code}\n`)
      expect(status).toBe(code)
    }
  })

  test.skipIf(natural)('on Bun and on Node before 24 it exits at once', async () => {
    const { status, stdout } = await runEntry(entry, ['3'])
    expect(stdout).toBe('process.exit(3)\nexit 3\n')
    expect(status).toBe(3)
  })

  test('something left open keeps it alive for a moment only', async () => {
    const started = performance.now()
    const { status, stdout } = await runEntry(entry, ['4', 'interval'])
    expect(stdout).toBe('process.exit(4)\nexit 4\n')
    expect(status).toBe(4)
    expect(performance.now() - started).toBeLessThan(30_000)
  })

  // process.exit() cut such work off: its failure was never the command's.
  test.each(['rejects', 'throws', 'handled'])('work left behind that fails after the end changes neither the code nor the output: %s', async (left) => {
    for (const code of [0, 3]) {
      const { status, stderr } = await runEntry(entry, [String(code), left])
      expect(stderr).toBe('')
      expect(status).toBe(code)
    }
  })

  test('an entry still awaiting something ends with the code, not with the 13 Node has for that', async () => {
    for (const code of [0, 3]) expect((await runEntry(entry, [String(code), 'pending'])).status).toBe(code)
  })
})
