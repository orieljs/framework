import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderServerRouteTypes } from '@orieljs/inertia'
import ts from 'typescript'
import { expect, test } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..')
const table = { 'posts.show': { uri: 'posts/{post}', methods: ['GET', 'HEAD'] }, home: { uri: '/', methods: ['GET', 'HEAD'] } }

test('renders the RouteList augmentation for both framework entry points', () => {
  const source = renderServerRouteTypes(table)
  expect(source).toContain("declare module '@orieljs/framework' {\n  interface RouteList {\n    'posts.show': { post: unknown }\n    'home': Record<never, never>\n  }\n}")
  expect(source).toContain("declare module '@orieljs/framework/contracts' {")
})

test('the generated names type route() and redirect().route() on the server', () => {
  // Outside tests/ (the repo tsconfig must not see this augmentation), inside the repo (node_modules resolve).
  const dir = mkdtempSync(join(ROOT, '.tmp-types-'))
  try {
    writeFileSync(join(dir, 'routes.d.ts'), renderServerRouteTypes(table))
    writeFileSync(
      join(dir, 'check.ts'),
      [
        "import { redirect, route } from '@orieljs/framework'",
        "route('posts.show', { post: 1 })",
        "redirect().route('home')",
        '// @ts-expect-error: not a route name',
        "route('posts.missing')",
        '',
      ].join('\n'),
    )
    const config = ts.getParsedCommandLineOfConfigFile(join(ROOT, 'tsconfig.base.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })!
    const program = ts.createProgram([join(dir, 'routes.d.ts'), join(dir, 'check.ts')], { ...config.options, noEmit: true })
    const diagnostics = ts.getPreEmitDiagnostics(program).filter((diagnostic) => diagnostic.file?.fileName.startsWith(dir))
    expect(diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 120_000)
