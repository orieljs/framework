import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const file = join(import.meta.dirname, '../../src/Oriel/VSCode/snippets/orieljs.code-snippets')
const snippets = JSON.parse(readFileSync(file, 'utf8')) as Record<string, { prefix: string; body: string[]; description: string; scope: string }>

/** A snippet's text with its placeholders filled by their defaults: `${1:Name}` → `Name`, `$0` → ``. */
const filled = (body: string[]) => body.join('\n').replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\d+/g, '')

test('every snippet starts oriel-, has a body with a placeholder, and says what it writes', () => {
  for (const [name, snippet] of Object.entries(snippets)) {
    expect(snippet.prefix, name).toMatch(/^oriel-[a-z-]+$/)
    expect(snippet.body.length, name).toBeGreaterThan(0)
    expect(snippet.body.join('\n'), name).toContain('${1:')
    expect(snippet.description, name).toMatch(/\S/)
    expect(['typescript', 'typescriptreact', 'typescript,typescriptreact'], name).toContain(snippet.scope)
  }
})

test('the controller, model, migration, form request, Live component, route group, mailable and notification', () => {
  const byPrefix = new Map(Object.values(snippets).map((snippet) => [snippet.prefix, filled(snippet.body)]))
  // Each as the make:* command writes it (src/Oriel/Console/commands/make/stubs.ts, Live's and the migrator's stubs).
  expect(byPrefix.get('oriel-controller')).toContain('export class NameController extends Controller {')
  expect(byPrefix.get('oriel-resource-controller')).toMatch(/async index\(\)[\s\S]*async destroy\(id: unknown\)/)
  expect(byPrefix.get('oriel-model')).toContain('export class Name extends Model {\n  protected override fillable: string[] = []')
  expect(byPrefix.get('oriel-migration')).toMatch(/export default class extends Migration[\s\S]*Schema\.create\('table'[\s\S]*Schema\.dropIfExists\('table'\)/)
  expect(byPrefix.get('oriel-request')).toMatch(/export class NameRequest extends FormRequest[\s\S]*rules\(\) \{\n {4}return \{/)
  expect(byPrefix.get('oriel-live')).toContain('export default class Name extends Component {\n  render() {')
  expect(byPrefix.get('oriel-route-group')).toMatch(/^Route\.middleware\(\['auth'\]\)\.group\(\(\) => \{/)
  expect(byPrefix.get('oriel-mail')).toMatch(/export class Name extends Mailable implements ShouldQueue[\s\S]*return \{ view: 'mail\.name' \}/)
  expect(byPrefix.get('oriel-notification')).toMatch(/export class Name extends Notification implements ShouldQueue[\s\S]*toMail\(_notifiable: Notifiable\): MailMessage/)
})
