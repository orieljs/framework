import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { afterAll, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const dir = mkdtempSync(join(import.meta.dirname, '.tmp-app-rule-types-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test("an app types its own Validator.extend() rule by merging into ValidationRuleTypes", { timeout: 60_000 }, () => {
  writeFileSync(
    join(dir, 'rules.d.ts'),
    [
      "declare module '@orieljs/framework/contracts' {",
      '  interface ValidationRuleTypes<Parameters extends string = string> {',
      '    slug: { value: string }',
      "    one_of: { value: import('@orieljs/framework/contracts').RuleParameterList<Parameters> }",
      '  }',
      '}',
      'export {}',
      '',
    ].join('\n'),
  )
  writeFileSync(
    join(dir, 'check.ts'),
    [
      "import { FormRequest, request } from '@orieljs/framework'",
      'class TagRequest extends FormRequest {',
      "  rules() { return { name: 'required|slug', kind: 'required|one_of:a,b' } as const }",
      '}',
      'export async function store() {',
      '  const tag = await TagRequest.validate()',
      '  const name: string = tag.name',
      "  const kind: 'a' | 'b' = tag.kind",
      "  const inline = await request().validate({ slug: 'slug' })",
      '  const slug: string | undefined = inline.slug',
      '  return [name, kind, slug]',
      '}',
      '',
    ].join('\n'),
  )
  const program = ts.createProgram([join(dir, 'rules.d.ts'), join(dir, 'check.ts')], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['oriel-source'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
  })
  const errors = ts.getPreEmitDiagnostics(program).filter((d) => d.file?.fileName.startsWith(dir))
  expect(errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([])
})
