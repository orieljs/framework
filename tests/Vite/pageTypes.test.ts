import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generatePageTypes, renderPageTypes } from '@orieljs/vite'
import ts from 'typescript'
import { expect, test } from 'vitest'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'app')
const GOLDEN = join(FIXTURE, 'resources', 'js', 'oriel', 'pages.d.ts')
const ROOT = join(import.meta.dirname, '..', '..')

/**
 * Writes `files` into a temporary app, renders its page types, then compiles them with a check file. The app sits
 * outside tests/ (the repo tsconfig must not see its augmentation) but inside the repo (node_modules resolve).
 */
function compileTempApp(files: Record<string, string>, check: string): { source: string; errors: string[] } {
  const dir = mkdtempSync(join(ROOT, '.tmp-types-'))
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(dir, name, '..'), { recursive: true })
      writeFileSync(join(dir, name), content)
    }
    const output = join(dir, 'resources', 'js', 'oriel', 'pages.d.ts')
    const tsconfig = join(ROOT, 'tsconfig.base.json')
    const { source } = renderPageTypes({ root: dir, output, tsconfig })
    mkdirSync(join(output, '..'), { recursive: true })
    writeFileSync(output, source)
    writeFileSync(join(dir, 'check.ts'), check)
    const config = ts.getParsedCommandLineOfConfigFile(tsconfig, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })!
    // skipLibCheck off: errors inside the generated .d.ts are reported, not skipped.
    const program = ts.createProgram([output, join(dir, 'check.ts'), ...Object.keys(files).map((name) => join(dir, name))], { ...config.options, noEmit: true, skipLibCheck: false })
    const diagnostics = ts.getPreEmitDiagnostics(program).filter((diagnostic) => diagnostic.file?.fileName.startsWith(dir))
    return { source, errors: diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('renders the committed page types for the fixture app', () => {
  const result = renderPageTypes({ root: FIXTURE, output: GOLDEN })
  expect(result.source).toBe(readFileSync(GOLDEN, 'utf8'))
  expect(result.pages).toBe(6)
}, 60_000)

test('warns about pages whose props it cannot type', () => {
  const result = renderPageTypes({ root: FIXTURE, output: GOLDEN })
  expect(result.warnings).toEqual(['Page [Odd] at routes/web.ts:8 has props typed as unknown: move it into a controller method for exact types.'])
}, 60_000)

test('generatePageTypes() writes the file and creates its folder', async () => {
  const output = mkdtempSync(join(tmpdir(), 'oriel-pages-'))
  try {
    const file = join(output, 'nested', 'pages.d.ts')
    const result = await generatePageTypes({ root: FIXTURE, output: file })
    expect(readFileSync(file, 'utf8')).toContain("declare module '@orieljs/inertia-client' {")
    expect(result).toMatchObject({ output: file, pages: 6 })
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
}, 60_000)

test('controllers and middleware exported as default classes are referenced through default', () => {
  const { source, errors } = compileTempApp(
    {
      'app/Http/Controllers/PostController.ts': [
        "import { inertia } from '@orieljs/framework'",
        'export default class PostController {',
        "  show() { return inertia('Posts/Show', { id: 1 }) }",
        "  static list() { return inertia('Posts/List', { ids: [1] }) }",
        '}',
        '',
      ].join('\n'),
      'app/Http/Middleware/HandleInertiaRequests.ts': [
        "import { InertiaMiddleware } from '@orieljs/framework'",
        'export default class HandleInertiaRequests extends InertiaMiddleware {}',
        '',
      ].join('\n'),
    },
    [
      "import type { PageProps } from '@orieljs/inertia-client'",
      "export const show: PageProps<'Posts/Show'>['id'] = 1",
      "export const list: PageProps<'Posts/List'>['ids'] = [1]",
      '// @ts-expect-error: id is a number',
      "export const wrong: PageProps<'Posts/Show'>['id'] = 'one'",
      '',
    ].join('\n'),
  )
  expect(errors).toEqual([])
  expect(source).toContain("import('../../../app/Http/Controllers/PostController').default['show']")
  expect(source).toContain("(typeof import('../../../app/Http/Controllers/PostController').default)['list']")
  expect(source).toContain("SharedPropsFrom<import('../../../app/Http/Middleware/HandleInertiaRequests').default>")
}, 120_000)

test('component names with line terminators are escaped', () => {
  const { source, errors } = compileTempApp(
    {
      'app/Http/Controllers/OddController.ts': [
        "import { inertia } from '@orieljs/framework'",
        'export class OddController {',
        "  show() { return inertia('Odd\\nName\\r\\u2028\\u2029', { id: 1 }) }",
        '}',
        '',
      ].join('\n'),
    },
    '',
  )
  expect(source).toContain("'Odd\\nName\\r\\u2028\\u2029': PagePropsFrom<")
  expect(source).not.toMatch(/[\r\u2028\u2029]/)
  expect(errors).toEqual([])
}, 120_000)
