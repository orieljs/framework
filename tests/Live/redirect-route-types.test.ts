import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderServerRouteTypes } from '@orieljs/inertia'
import ts from 'typescript'
import { afterAll, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const dir = mkdtempSync(join(import.meta.dirname, '.tmp-app-redirect-route-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const table = {
  'posts.show': { uri: 'posts/{post}', methods: ['GET', 'HEAD'] },
  'tags.index': { uri: 'tags/{letter?}', methods: ['GET', 'HEAD'] },
  dashboard: { uri: 'dashboard', methods: ['GET', 'HEAD'] },
}

/** Each line's type errors inside a Live component's action, against the route types `oriel route:types` writes. */
function errorsByLine(lines: string[]): Record<number, string[]> {
  writeFileSync(join(dir, 'routes.d.ts'), renderServerRouteTypes(table))
  const file = join(dir, `check-${Math.random().toString(36).slice(2)}.ts`)
  const prelude = [
    "import { Component } from '@orieljs/framework'",
    'declare const post: { getRouteKey(): number }',
    'export class Go extends Component {',
    "  render() { return '<div></div>' }",
    '  go() {',
  ]
  writeFileSync(file, [...prelude, ...lines, '  }', '}', ''].join('\n'))
  const program = ts.createProgram([join(dir, 'routes.d.ts'), file], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['oriel-source'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
  })
  const source = program.getSourceFile(file)!
  const errors: Record<number, string[]> = {}
  for (const diagnostic of ts.getPreEmitDiagnostics(program, source)) {
    const line = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1 - prelude.length
    ;(errors[line] ??= []).push(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
  }
  return errors
}

test("redirectRoute() takes the route's parameters, then the navigate option", { timeout: 60_000 }, () => {
  expect(
    errorsByLine([
      "this.redirectRoute('posts.show', post)",
      "this.redirectRoute('posts.show', { post: 1, page: 2 }, { navigate: true })",
      "this.redirectRoute('tags.index')",
      "this.redirectRoute('dashboard', undefined, { navigate: true })",
    ]),
  ).toEqual({})
})

test('a missing parameter, an unknown route or a wrong option is a type error', { timeout: 60_000 }, () => {
  const errors = errorsByLine([
    "this.redirectRoute('posts.show')",
    "this.redirectRoute('posts.missing')",
    "this.redirectRoute('dashboard', undefined, { navigate: 'yes' })",
  ])
  expect(Object.keys(errors).map(Number)).toEqual([1, 2, 3])
  expect(errors[1]!.join('\n')).toMatch(/Expected 2-3 arguments, but got 1/)
  expect(errors[2]!.join('\n')).toMatch(/'"posts.missing"' is not assignable to parameter of type 'keyof RouteList'/)
  expect(errors[3]!.join('\n')).toMatch(/Type 'string' is not assignable to type 'boolean \| undefined'/)
})
