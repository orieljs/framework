import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Application, Live } from '@orieljs/framework'
import { ConsoleKernel } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import ts from 'typescript'
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript, vitest and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const app = mkdtempSync(join(import.meta.dirname, '.tmp-app-live-'))
afterAll(() => rmSync(app, { recursive: true, force: true }))

mkdirSync(join(app, 'config'))
writeFileSync(join(app, 'config', 'app.ts'), `export default { name: 'Stubs', env: 'testing', key: 'base64:${Buffer.alloc(32, 7).toString('base64')}' }\n`)
mkdirSync(join(app, 'tests'))
// The skeleton's tests/TestCase.ts, pointed at this app.
writeFileSync(
  join(app, 'tests', 'TestCase.ts'),
  `import { join } from 'node:path'
import { Application } from '@orieljs/framework'
import { TestCase as BaseTestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach } from 'vitest'

export class TestCase extends BaseTestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication(): Promise<Application> {
    return Application.configure({ basePath: join(import.meta.dirname, '..') }).create()
  }
}
`,
)

class StubTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  override createApplication() {
    return Application.configure({ basePath: app }).create()
  }
}
const t = StubTest.boot()

/** Type errors in `files`, compiled like an app: the framework as the JSX source, through its TypeScript sources. */
function typeErrors(files: string[]): string[] {
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['oriel-source'],
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: '@orieljs/framework',
    strict: true,
    noImplicitOverride: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
  })
  return files.flatMap((file) => {
    const source = program.getSourceFile(file)!
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  })
}

test('make:live --test writes a component and a test that compile and run against the framework', async () => {
  const kernel = t.app.make(ConsoleKernel)
  expect(await kernel.call('make:live', { name: 'Posts/CreatePost', '--test': true })).toBe(0)
  const component = join(app, 'app', 'Live', 'Posts', 'CreatePost.tsx')
  const testFile = join(app, 'tests', 'Feature', 'Live', 'Posts', 'CreatePost.test.ts')
  expect(readFileSync(component, 'utf8')).toContain("import { Component } from '@orieljs/framework'")
  expect(readFileSync(testFile, 'utf8')).toContain("import { Live } from '@orieljs/framework'")

  expect(typeErrors([component, testFile])).toEqual([])

  // What the generated test asserts, run here through the real update pipeline.
  const { default: CreatePost } = (await import(component)) as { default: Parameters<typeof Live.test>[0] }
  const live = await Live.test(CreatePost)
  expect(live.html()).toContain('<div')
}, 60_000)
