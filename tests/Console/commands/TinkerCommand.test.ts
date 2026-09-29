import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, QueuedConsoleInput, TinkerCommand } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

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
