import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { afterAll, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const dir = mkdtempSync(join(import.meta.dirname, '.tmp-app-directives-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Each line's type errors, compiled like an app's TSX: the framework as the JSX source, through its sources. */
function errorsByLine(lines: string[]): Record<number, string[]> {
  const file = join(dir, `view-${Math.random().toString(36).slice(2)}.tsx`)
  writeFileSync(file, `${lines.map((line, index) => `export const line${index + 1} = ${line}`).join('\n')}\n`)
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['oriel-source'],
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: '@orieljs/framework',
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
  })
  const source = program.getSourceFile(file)!
  const errors: Record<number, string[]> = {}
  for (const diagnostic of ts.getPreEmitDiagnostics(program, source)) {
    const line = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1
    ;(errors[line] ??= []).push(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
  }
  return errors
}

test("every directive form the kits, the blog and Live's docs use compiles, beside any other attribute", { timeout: 60_000 }, () => {
  expect(
    errorsByLine([
      '<button type="button" class="btn" o:click="save" o:click-prevent="a" o:click-once="b" o:confirm="Sure?" o:confirm-prompt="Type DELETE|DELETE" />',
      '<input o:model="title" o:model-live="title" o:model-blur="title" o:model-live-debounce-500ms="title" o:model-number="age" o:model-live-number="age" />',
      '<div o:loading o:loading-delay o:loading-remove o:loading-class="opacity-50" o:loading-attr="disabled" o:target="save,title" />',
      '<div o:poll o:poll-100ms="tick" o:poll-5s-keep-alive o:poll-visible="refresh" o:offline o:offline-class="dim" />',
      '<a href="/posts" o:navigate o:navigate-hover>Posts</a>',
      '<input o:keydown-enter="send" o:keydown-escape-window="close" o:keydown-escape-stop="close" o:keyup="search" />',
      '<p role="status" aria-live="polite" o:announce o:key={7} />',
      '<form o:submit="save" method="post" data-id={1} hx-post="/x" x-on:click="open = true" onclick="go()" />',
      '<svg viewBox="0 0 1 1" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a" /></svg>',
      '<details open><summary>More</summary></details>',
      '<a href="/" o:navigate={1 > 0} o:loading={false} o:confirm={2 > 1} o:poll={false} o:offline={1 > 0} o:announce={false} />',
      '<input type="search" o:search="find" />',
      "<div {...{ 'o:saved': 'refresh' }} />",
      '<div o="1" />',
    ]),
  ).toEqual({})
})

test('an o: name that is no directive or event, or a wrong value, is a type error', { timeout: 60_000 }, () => {
  const errors = errorsByLine([
    '<button o:clik="save" />',
    '<input o:modle="title" />',
    '<input o:model={5} />',
    '<input o:model-live={5} />',
    '<button o:click={true} />',
    '<a o:navigate="yes" />',
    '<button o:saved="refresh" />',
  ])
  expect(Object.keys(errors).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7])
  expect(errors[1]!.join('\n')).toMatch(/Property 'o:clik' does not exist/)
  expect(errors[2]!.join('\n')).toMatch(/Property 'o:modle' does not exist/)
  expect(errors[3]!.join('\n')).toMatch(/Type 'number' is not assignable to type 'string'/)
  expect(errors[4]!.join('\n')).toMatch(/Type 'number' is not assignable to type 'string'/)
  expect(errors[5]!.join('\n')).toMatch(/Type 'boolean' is not assignable to type 'string'/)
  expect(errors[6]!.join('\n')).toMatch(/Type 'string' is not assignable to type 'boolean \| undefined'/)
  expect(errors[7]!.join('\n')).toMatch(/Property 'o:saved' does not exist/)
})
