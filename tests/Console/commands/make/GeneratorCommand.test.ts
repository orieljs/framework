import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, GeneratorCommand, Kernel, QueuedConsoleInput } from '@orieljs/console'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

class TestGenerator extends GeneratorCommand {
  override readonly signature = 'make:widget {name} {--force}'
  override description = 'Create a widget'
  protected override type(): string {
    return 'Widgets'
  }
  protected override suffix(): string {
    return 'Widget'
  }
  protected override stub(): string {
    return 'export class {{ class }} {}\n'
  }
}

let base: string
let app: Container

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-console-'))
  app = new Container()
  app.instance(Application, { appPath: (p = '') => join(base, 'app', p) } as unknown as Application)
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

async function run(argv: string[]) {
  const output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  kernel.register(TestGenerator)
  const code = await kernel.handle(argv)
  return { code, output }
}

describe('GeneratorCommand', () => {
  test('renders the stub with the class placeholder and appends the suffix', async () => {
    const { code, output } = await run(['make:widget', 'Fancy'])
    expect(code).toBe(0)
    const file = join(base, 'app/Widgets/FancyWidget.ts')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('export class FancyWidget {}\n')
    expect(output.stdout).toBe(`Widget [${file}] created successfully.\n`)
  })

  test('does not double the suffix if the name already ends with it', async () => {
    await run(['make:widget', 'FancyWidget'])
    expect(existsSync(join(base, 'app/Widgets/FancyWidget.ts'))).toBe(true)
  })

  test('a slash in the name creates a subdirectory, and studly-cases each segment', async () => {
    await run(['make:widget', 'admin/panel'])
    expect(existsSync(join(base, 'app/Widgets/Admin/PanelWidget.ts'))).toBe(true)
  })

  test('refuses to overwrite an existing file without --force', async () => {
    await run(['make:widget', 'Fancy'])
    const { code, output } = await run(['make:widget', 'Fancy'])
    expect(code).toBe(1)
    expect(output.stderr).toBe('Widget already exists.\n')
  })

  test('--force overwrites an existing file', async () => {
    await run(['make:widget', 'Fancy'])
    const file = join(base, 'app/Widgets/FancyWidget.ts')
    const { code } = await run(['make:widget', 'Fancy', '--force'])
    expect(code).toBe(0)
    expect(existsSync(file)).toBe(true)
  })

  test('a missing name exits 1 with a clear message', async () => {
    class NoArgGenerator extends GeneratorCommand {
      override readonly signature = 'make:noarg {name?} {--force}'
      override description = 'x'
      protected override type() {
        return 'Widgets'
      }
      protected override stub() {
        return ''
      }
    }
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(NoArgGenerator)
    expect(await kernel.handle(['make:noarg'])).toBe(1)
    expect(output.stderr).toContain('A name is required')
  })
})
