import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, QueuedConsoleInput, TinkerCommand } from '@orieljs/console'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT, runEntry } from '../support/runtime'

describe('TinkerCommand', () => {
  test('starts a REPL and puts `app` in its context; exits 0 when the REPL exits', async () => {
    const app = new Container()
    app.instance(Application, { version: '0.1.0-alpha.0' } as unknown as Application)

    let capturedContext: Record<string, unknown> | undefined
    let exitListener: (() => void) | undefined
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(
      new TinkerCommand({
        start: () => {
          const context: Record<string, unknown> = {}
          capturedContext = context
          return {
            context,
            on: (event, listener) => {
              if (event === 'exit') exitListener = listener
            },
          }
        },
      }),
    )

    const promise = kernel.handle(['tinker'])
    expect(exitListener).toBeDefined()
    exitListener!()
    expect(await promise).toBe(0)
    expect(capturedContext?.app).toMatchObject({ version: '0.1.0-alpha.0' })
  })
})

// node:repl turns domains on for the whole process (events.usingDomains), which costs every event emitted: loading the
// console package must not load it; only running tinker does.
test('loading the console package leaves domains off', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-tinker-domains-'))
  try {
    const probe = join(dir, 'probe.mts')
    writeFileSync(
      probe,
      `import events from 'node:events'\nawait import(${JSON.stringify(join(ROOT, 'src/Oriel/Console/index.ts'))})\nconsole.log(String((events as { usingDomains?: boolean }).usingDomains))\n`,
    )
    const { status, stdout, stderr } = await runEntry(probe, [])
    expect(status, stderr).toBe(0)
    expect(stdout.trim()).not.toBe('true')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
