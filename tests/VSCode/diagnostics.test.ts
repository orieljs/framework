import { describe, expect, test } from 'vitest'
import { diagnosticsFor } from '../../src/Oriel/VSCode/core/diagnostics'
import { info } from './fixture'

const IMPORTS = "import { Component, FormRequest, config, view } from '@orieljs/framework'\n"

/** The warnings for a source, with the text each one covers. */
function warnings(source: string, fileName = 'app/Http/Requests/PostRequest.ts') {
  return diagnosticsFor(source, fileName, info).map(({ range, message, code }) => ({ text: source.slice(...range), message, code }))
}

describe('diagnosticsFor', () => {
  test('an unknown rule, with the closest one', () => {
    const source = `${IMPORTS}export class PostRequest extends FormRequest {\n  rules() {\n    return { title: 'requird|string', body: ['nullabel', 'string'], slug: 'zzzzz' } as const\n  }\n}`
    expect(warnings(source)).toEqual([
      { text: 'requird', message: 'Unknown validation rule "requird". Did you mean "required"?', code: 'unknown-rule' },
      { text: 'nullabel', message: 'Unknown validation rule "nullabel". Did you mean "nullable"?', code: 'unknown-rule' },
      { text: 'zzzzz', message: 'Unknown validation rule "zzzzz".', code: 'unknown-rule' },
    ])
  })

  test('the flags the validator reads itself are rules too', () => {
    const source = `${IMPORTS}export class PostRequest extends FormRequest {\n  rules() {\n    return { title: 'bail|nullable|sometimes|string' } as const\n  }\n}`
    expect(warnings(source)).toEqual([])
  })

  test('an unknown view', () => {
    expect(warnings(`${IMPORTS}export const show = () => view('welcom')`, 'routes/web.ts')).toEqual([
      { text: 'welcom', message: 'Unknown view "welcom". Did you mean "welcome"?', code: 'unknown-view' },
    ])
  })

  test("an action or property the Live component doesn't have", () => {
    const source = `${IMPORTS}export default class Posts extends Component {\n  title = ''\n  save() {}\n  render() {\n    return <form o:submit="sav"><input o:model="titel" /><button o:click="save(1)" /><button o:click="$refresh" /></form>\n  }\n}`
    expect(warnings(source, 'app/Live/Posts.tsx')).toEqual([
      { text: 'sav', message: 'Unknown action "sav" on the Live component posts. Did you mean "save"?', code: 'unknown-action' },
      { text: 'titel', message: 'Unknown property "titel" on the Live component posts. Did you mean "title"?', code: 'unknown-property' },
    ])
  })

  test("no warning without the app's own answer: a rule it extends would look unknown", () => {
    const source = `${IMPORTS}export class PostRequest extends FormRequest {\n  rules() {\n    return { title: 'requird|uppercase_first' } as const\n  }\n}`
    expect(diagnosticsFor(source, 'app/Http/Requests/PostRequest.ts', info, false)).toEqual([])
  })

  test('no warning for a config key the app may set at run time, nor outside a Live component', () => {
    expect(warnings(`${IMPORTS}export const name = config('app.not_there_yet')`, 'routes/web.ts')).toEqual([])
    expect(warnings('export default function Card() {\n  return <button o:click="anything" />\n}', 'resources/views/card.tsx')).toEqual([])
  })
})
