import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { ConfigRepository, type Application, type CommandContext, type ConsoleKernel } from '@orieljs/contracts'
import { Str } from '@orieljs/support'

/** app/Live/<Path>.tsx, written by make:live. */
export const COMPONENT_STUB = `import { Component } from '@orieljs/framework'

export default class {{ class }} extends Component {
  render() {
    return <div></div>
  }
}
`

/** tests/Feature/Live/<Path>.test.ts, written by make:live --test. */
export const TEST_STUB = `import { Live } from '@orieljs/framework'
import { expect, test } from 'vitest'
import {{ class }} from '{{ component }}'
import { TestCase } from '{{ testCase }}'

TestCase.boot()

test('{{ name }} renders', async () => {
  const component = await Live.test({{ class }})
  expect(component.html()).toContain('<div')
})
`

const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** An import specifier from `from` (a file) to `to` (a file, extension dropped), always relative (./ or ../). */
function importPath(from: string, to: string): string {
  const path = relative(dirname(from), to).split(sep).join('/').replace(/\.tsx?$/, '')
  return path.startsWith('.') ? path : `./${path}`
}

/** make:live Posts/CreatePost [--test] [--force] (Livewire's make:livewire). */
export function registerLiveCommands(kernel: ConsoleKernel, app: Application): void {
  kernel
    .command('make:live {name : The component name, e.g. Posts/CreatePost} {--test : Also create a test} {--force : Overwrite existing files}', async function (this: CommandContext) {
      const segments = String(this.argument('name') ?? '')
        .split(/[/\\.]+/)
        .filter((segment) => segment !== '')
        .map((segment) => Str.studly(segment))
      if (segments.length === 0 || !segments.every((segment) => CLASS_NAME.test(segment))) {
        this.error(`Component name [${String(this.argument('name'))}] is not valid: use names like Posts/CreatePost.`)
        return 1
      }
      const className = segments.at(-1)!
      const config = app.bound(ConfigRepository) ? app.make(ConfigRepository) : undefined
      const directory = config?.get<string>('live.class_path') ?? app.appPath('Live')
      const file = join(directory, ...segments.slice(0, -1), `${className}.tsx`)
      const force = this.option('force') === true
      if (existsSync(file) && !force) {
        this.error(`Component [${relative(app.basePath(), file)}] already exists.`)
        return 1
      }
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, COMPONENT_STUB.replace('{{ class }}', () => className))
      this.info(`Component [${relative(app.basePath(), file)}] created successfully.`)

      if (this.option('test') === true) {
        const testFile = app.basePath(join('tests', 'Feature', 'Live', ...segments.slice(0, -1), `${className}.test.ts`))
        if (existsSync(testFile) && !force) {
          this.error(`Test [${relative(app.basePath(), testFile)}] already exists.`)
          return 1
        }
        const name = segments.map((segment) => Str.kebab(segment)).join('.')
        const test = TEST_STUB.replaceAll('{{ class }}', () => className)
          .replace('{{ component }}', () => importPath(testFile, file))
          .replace('{{ testCase }}', () => importPath(testFile, app.basePath(join('tests', 'TestCase.ts'))))
          .replace('{{ name }}', () => name)
        await mkdir(dirname(testFile), { recursive: true })
        await writeFile(testFile, test)
        this.info(`Test [${relative(app.basePath(), testFile)}] created successfully.`)
      }
      return 0
    })
    .purpose('Create a new Live component')
}
