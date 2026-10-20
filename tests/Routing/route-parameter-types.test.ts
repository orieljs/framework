import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderServerRouteTypes } from '@orieljs/inertia'
import ts from 'typescript'
import { afterAll, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const dir = mkdtempSync(join(import.meta.dirname, '.tmp-app-route-parameters-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const table = {
  'posts.show': { uri: 'posts/{post}', methods: ['GET', 'HEAD'] },
  'posts.comments.show': { uri: 'posts/{post}/comments/{comment:slug}', methods: ['GET', 'HEAD'] },
  'tags.index': { uri: 'tags/{letter?}', methods: ['GET', 'HEAD'] },
  dashboard: { uri: 'dashboard', methods: ['GET', 'HEAD'] },
}

/** Each line's type errors, against the route types `oriel route:types` writes for `table`. */
function errorsByLine(lines: string[]): Record<number, string[]> {
  writeFileSync(join(dir, 'routes.d.ts'), renderServerRouteTypes(table))
  const file = join(dir, `check-${Math.random().toString(36).slice(2)}.ts`)
  const prelude = [
    "import { redirect, route } from '@orieljs/framework'",
    'declare const post: { getRouteKey(): number }',
    'declare const comment: { getRouteKey(): string }',
  ]
  writeFileSync(file, [...prelude, ...lines.map((line, index) => `export const line${index + 1} = ${line}`), ''].join('\n'))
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

test("route() and redirect().route() take a route's parameters as Laravel's helpers do", { timeout: 60_000 }, () => {
  expect(
    errorsByLine([
      "route('posts.show', { post })",
      "route('posts.show', { post: 1, page: 2 })",
      "route('posts.show', post)",
      "route('posts.comments.show', [post, comment])",
      "route('posts.comments.show', { post: 'hello', comment }, false)",
      "route('tags.index')",
      "route('tags.index', { letter: 'a' })",
      "route('dashboard')",
      "redirect().route('posts.show', post)",
      "redirect().route('dashboard', undefined, 303)",
    ]),
  ).toEqual({})
})

test('a missing parameter, a parameter that is no value or model, or an unknown name, is a type error', { timeout: 60_000 }, () => {
  const errors = errorsByLine([
    "route('posts.show')",
    "route('posts.show', { psot: 1 })",
    "route('posts.show', { post: { id: 1 } })",
    "redirect().route('posts.comments.show', { post })",
    "route('posts.missing')",
  ])
  expect(Object.keys(errors).map(Number)).toEqual([1, 2, 3, 4, 5])
  expect(errors[1]!.join('\n')).toMatch(/Expected 2-3 arguments, but got 1/)
  expect(errors[2]!.join('\n')).toMatch(/'\{ psot: number; \}' is not assignable to parameter of type/)
  expect(errors[3]!.join('\n')).toMatch(/'id' does not exist in type '\{ getRouteKey\(\): unknown; \}'/)
  expect(errors[4]!.join('\n')).toMatch(/is not assignable to parameter of type/)
  expect(errors[5]!.join('\n')).toMatch(/'"posts.missing"' is not assignable to parameter of type 'keyof RouteList'/)
})
