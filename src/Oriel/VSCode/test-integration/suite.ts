// The integration suite, run inside VS Code by run.mjs: the extension's features on fixture apps, as an editor user
// gets them. ORIELJS_SUITE picks the trusted or the restricted checks; ORIELJS_APPS has the apps' folders.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import * as vscode from 'vscode'

const apps = JSON.parse(process.env.ORIELJS_APPS ?? '{}') as { a: string; b: string; restricted: string; real?: string }

type Check = [name: string, run: () => Promise<void>]

/** Called by VS Code's test runner: every check of the suite, then a failure if any check failed. */
export async function run(): Promise<void> {
  await vscode.extensions.getExtension('orieljs.orieljs')!.activate()
  const suite = process.env.ORIELJS_SUITE
  const checks = suite === 'restricted' ? restrictedChecks() : suite === 'real' ? realChecks(apps.real!) : trustedChecks()
  const failures: string[] = []
  for (const [name, check] of checks) {
    try {
      await check()
      console.log(`  ✓ ${name}`)
    } catch (error) {
      failures.push(name)
      console.log(`  ✗ ${name}\n${error instanceof Error ? error.stack : String(error)}`)
    }
  }
  if (failures.length > 0) throw new Error(`${failures.length} of ${checks.length} checks failed: ${failures.join('; ')}`)
}

const RULES = `import { FormRequest } from '@orieljs/framework'

export class ProbeRequest extends FormRequest {
  rules() {
    return { title: 'required|', body: 'string' } as const
  }
}
`

function trustedChecks(): Check[] {
  return [
    ['ide:info runs in a trusted folder', async () => {
      await eventually(() => assert(ran(apps.a).includes('ide:info'), `.oriel-ran: ${ran(apps.a)}`))
    }],
    ['rule names complete after a | in rules()', async () => {
      const document = await open(write(apps.a, 'app/Http/Requests/ProbeRequest.ts', RULES))
      await eventually(async () => {
        const labels = await completions(document, after(document, "'required|"))
        assert(labels.includes('nullable') && labels.includes('max'), `labels: ${labels.slice(0, 20).join(', ')}`)
      })
    }],
    ["config() completes the app's keys", async () => {
      const document = await open(write(apps.a, 'app/probe-config.ts', "import { config } from '@orieljs/framework'\n\nexport const name = config('app.')\n"))
      await eventually(async () => {
        const labels = await completions(document, after(document, "config('app."))
        assert(labels.includes('app.name'), `labels: ${labels.slice(0, 20).join(', ')}`)
      })
    }],
    ["an o: event completes the Live component's actions", async () => {
      const document = await open(vscode.Uri.file(join(apps.a, 'app/Live/Posts.tsx')))
      await eventually(async () => {
        const labels = await completions(document, after(document, 'o:submit="'))
        assert(labels.includes('save'), `labels: ${labels.slice(0, 20).join(', ')}`)
      })
    }],
    ["a rule's hover ends with its docs link", async () => {
      const document = await open(write(apps.a, 'app/Http/Requests/ProbeRequest.ts', RULES))
      await eventually(async () => {
        const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', document.uri, after(document, "'requ"))
        const text = hovers.flatMap((hover) => hover.contents.map((content) => (typeof content === 'string' ? content : content.value))).join('\n')
        assert(text.trim().split('\n').at(-1)!.includes('https://orieljs.vercel.app/docs/validation#required'), `hover: ${text}`)
      })
    }],
    ["go to definition on view('welcome') opens the view", async () => {
      const document = await open(vscode.Uri.file(join(apps.a, 'routes/web.ts')))
      await eventually(async () => {
        const targets = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', document.uri, after(document, "view('wel"))
        const files = targets.map((target) => ('targetUri' in target ? target.targetUri : target.uri).fsPath)
        assert(files.includes(join(apps.a, 'resources/views/welcome.tsx')), `targets: ${files.join(', ')}`)
      })
    }],
    ['an unknown rule is one OrielJS warning', async () => {
      const uri = write(apps.a, 'app/Http/Requests/TypoRequest.ts', RULES.replace("'required|'", "'requird|string'"))
      await open(uri)
      await eventually(() => {
        const warnings = vscode.languages.getDiagnostics(uri).filter((diagnostic) => diagnostic.source === 'OrielJS')
        assert(warnings.length === 1, `warnings: ${warnings.map((warning) => warning.message).join('; ')}`)
        assert(warnings[0]!.severity === vscode.DiagnosticSeverity.Warning && warnings[0]!.message.includes('"requird"'), warnings[0]!.message)
      })
    }],
    ['each app of the workspace has its own data', async () => {
      const inB = await open(write(apps.b, 'app/Http/Requests/ProbeRequest.ts', RULES))
      const inA = await open(write(apps.a, 'app/Http/Requests/ProbeRequest.ts', RULES))
      await eventually(async () => {
        assert((await completions(inB, after(inB, "'required|"))).includes('only_in_b'), 'b has its rule')
        assert(!(await completions(inA, after(inA, "'required|"))).includes('only_in_b'), "a doesn't")
      })
    }],
    ['a burst of route changes runs route:types once', async () => {
      await eventually(() => assert(ran(apps.a).includes('ide:info')))
      const before = count(ran(apps.a), 'route:types')
      for (let i = 0; i < 3; i++) appendFileSync(join(apps.a, 'routes/web.ts'), `// change ${i}\n`)
      await eventually(() => assert(count(ran(apps.a), 'route:types') === before + 1, `route:types runs: ${count(ran(apps.a), 'route:types') - before}`))
      await sleep(2500)
      assert(count(ran(apps.a), 'route:types') === before + 1, `route:types ran ${count(ran(apps.a), 'route:types') - before} times`)
    }],
    ['the palette has the OrielJS commands', async () => {
      const commands = await vscode.commands.getCommands(true)
      for (const id of ['make', 'run', 'migrate', 'migrateFresh', 'serve', 'test', 'routeList', 'openDocs', 'refresh']) assert(commands.includes(`orieljs.${id}`), `orieljs.${id}`)
    }],
  ]
}

/** The features on an app made by create-oriel-app, read by its real `oriel ide:info`. */
function realChecks(app: string): Check[] {
  return [
    ["config() completes the app's keys, from its own ide:info", async () => {
      const document = await open(write(app, 'app/probe-config.ts', "import { config } from '@orieljs/framework'\n\nexport const name = config('app.')\n"))
      await eventually(async () => {
        const labels = await completions(document, after(document, "config('app."))
        assert(labels.includes('app.name') && labels.includes('app.timezone'), `labels: ${labels.slice(0, 20).join(', ')}`)
      }, 60_000)
    }],
    ['rule names complete, with their docs', async () => {
      const document = await open(write(app, 'app/Http/Requests/ProbeRequest.ts', RULES))
      await eventually(async () => {
        const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', document.uri, after(document, "'required|"), undefined, 200)
        const required = list.items.find((item) => item.label === 'required')
        const docs = required?.documentation
        assert(typeof docs === 'object' && docs.value.includes('The field is there and not empty'), `required's docs: ${JSON.stringify(docs)}`)
        assert(list.items.some((item) => item.label === 'nullable'), 'no nullable')
      })
    }],
    ["the Live component's actions and properties", async () => {
      const document = await open(vscode.Uri.file(join(app, 'app/Live/Posts.tsx')))
      await eventually(async () => {
        assert((await completions(document, after(document, 'o:submit="'))).includes('save'), 'actions')
        assert((await completions(document, after(document, 'o:model="'))).includes('title'), 'properties')
      })
    }],
    ["go to definition on view('welcome'), and on a route's name", async () => {
      const routes = await open(vscode.Uri.file(join(app, 'routes/web.ts')))
      const probe = await open(write(app, 'app/probe-route.ts', "import { route } from '@orieljs/framework'\n\nexport const url = route('posts.show', { post: 1 })\n"))
      await eventually(async () => {
        const view = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', routes.uri, after(routes, "view('wel"))
        assert(view.some((target) => target.uri.fsPath === join(app, 'resources/views/welcome.tsx')), 'view')
        const route = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', probe.uri, after(probe, "route('posts.sh"))
        assert(route.some((target) => target.uri.fsPath === join(app, 'routes/web.ts')), 'route')
      })
    }],
    ['an unknown rule and an unknown action are warnings', async () => {
      const uri = write(app, 'app/Http/Requests/TypoRequest.ts', RULES.replace("'required|'", "'requird|string'"))
      await open(uri)
      const live = vscode.Uri.file(join(app, 'app/Live/Posts.tsx'))
      const document = await open(live)
      const editor = await vscode.window.showTextDocument(document)
      await editor.edit((edit) => edit.replace(new vscode.Range(after(document, 'o:submit="'), after(document, 'o:submit="save')), 'sav'))
      await eventually(() => {
        const rules = vscode.languages.getDiagnostics(uri).filter((diagnostic) => diagnostic.source === 'OrielJS')
        assert(rules.length === 1 && rules[0]!.message.includes('Did you mean "required"?'), rules.map((warning) => warning.message).join('; '))
        const actions = vscode.languages.getDiagnostics(live).filter((diagnostic) => diagnostic.source === 'OrielJS')
        assert(actions.length === 1 && actions[0]!.message.includes('Unknown action "sav"'), actions.map((warning) => warning.message).join('; '))
      })
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor')
    }],
    ['a route change regenerates the route types', async () => {
      const generated = join(app, 'resources/js/oriel/routes.ts')
      const before = existsSync(generated) ? readFileSync(generated, 'utf8') : ''
      const name = `probe-${Date.now()}`
      appendFileSync(join(app, 'routes/web.ts'), `\nRoute.get('${name}', () => 'probe').name('${name}')\n`)
      await eventually(() => assert(readFileSync(generated, 'utf8') !== before && readFileSync(generated, 'utf8').includes(`'${name}'`), 'routes.ts unchanged'), 60_000)
    }],
  ]
}

function restrictedChecks(): Check[] {
  return [
    ['the window is restricted', async () => {
      assert(!vscode.workspace.isTrusted, 'the workspace is trusted')
    }],
    ['rule names still complete, from the installed docs', async () => {
      const document = await open(write(apps.restricted, 'app/Http/Requests/ProbeRequest.ts', RULES))
      await eventually(async () => {
        const labels = await completions(document, after(document, "'required|"))
        assert(labels.includes('required') && labels.includes('nullable'), `labels: ${labels.slice(0, 20).join(', ')}`)
      })
    }],
    ['nothing from the app runs', async () => {
      await sleep(3000)
      assert(!existsSync(join(apps.restricted, '.oriel-ran')), `.oriel-ran: ${ran(apps.restricted)}`)
    }],
  ]
}

function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Retries `check` until it passes or `timeoutMs` is up, then throws its last error. */
async function eventually(check: () => unknown, timeoutMs = 20_000): Promise<void> {
  const end = Date.now() + timeoutMs
  for (;;) {
    try {
      await check()
      return
    } catch (error) {
      if (Date.now() > end) throw error
      await sleep(250)
    }
  }
}

function write(app: string, file: string, text: string): vscode.Uri {
  const path = join(app, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return vscode.Uri.file(path)
}

async function open(uri: vscode.Uri): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(uri)
  await vscode.window.showTextDocument(document)
  return document
}

/** The position just after the first `marker` in the document. */
function after(document: vscode.TextDocument, marker: string): vscode.Position {
  const index = document.getText().indexOf(marker)
  assert(index !== -1, `no ${marker} in ${document.uri.fsPath}`)
  return document.positionAt(index + marker.length)
}

async function completions(document: vscode.TextDocument, position: vscode.Position): Promise<string[]> {
  const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', document.uri, position)
  return list.items.map((item) => (typeof item.label === 'string' ? item.label : item.label.label))
}

const ran = (app: string) => (existsSync(join(app, '.oriel-ran')) ? readFileSync(join(app, '.oriel-ran'), 'utf8') : '')

const count = (text: string, line: string) => text.split('\n').filter((entry) => entry === line).length
