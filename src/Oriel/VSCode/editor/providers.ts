import { join } from 'node:path'
import * as vscode from 'vscode'
import { completionsFor } from '../core/completions'
import { contextAt, type OrielContext } from '../core/contexts'
import { definitionFor } from '../core/definitions'
import { diagnosticsFor } from '../core/diagnostics'
import { hoverFor } from '../core/hovers'
import { readText, type OrielProject, type Projects } from './project'

const SELECTOR: vscode.DocumentSelector = [
  { language: 'typescript', scheme: 'file' },
  { language: 'typescriptreact', scheme: 'file' },
]

/** After these, a string may be starting or moving to its next part: a rule after `|`, a key after `.`. */
const TRIGGERS = ["'", '"', '`', '|', '.', ':', ',', '/', '=']

const KINDS: Record<OrielContext['kind'], vscode.CompletionItemKind> = {
  rule: vscode.CompletionItemKind.Keyword,
  config: vscode.CompletionItemKind.Property,
  env: vscode.CompletionItemKind.Variable,
  view: vscode.CompletionItemKind.File,
  route: vscode.CompletionItemKind.Reference,
  inertia: vscode.CompletionItemKind.File,
  'live-action': vscode.CompletionItemKind.Method,
  'live-property': vscode.CompletionItemKind.Field,
}

/** Completion, hover, go-to-definition and warnings for the strings Oriel reads, in .ts and .tsx files. */
export function registerProviders(context: vscode.ExtensionContext, projects: Projects): void {
  /** The Oriel string at a position, with the app it belongs to. */
  const at = (document: vscode.TextDocument, position: vscode.Position) => {
    const project = projects.forUri(document.uri)
    const file = project?.fileOf(document.uri)
    if (!project || !file) return undefined
    const found = contextAt(document.getText(), file, document.offsetAt(position))
    return found && { project, file, context: found }
  }
  const range = (document: vscode.TextDocument, [start, end]: [number, number]) => new vscode.Range(document.positionAt(start), document.positionAt(end))

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SELECTOR,
      {
        provideCompletionItems(document, position) {
          const found = at(document, position)
          if (!found) return undefined
          return completionsFor(found.context, found.project.info, found.project.docs, found.file).map((completion) => {
            const item = new vscode.CompletionItem(completion.label, KINDS[found.context.kind])
            item.detail = completion.detail
            if (completion.documentation) item.documentation = new vscode.MarkdownString(completion.documentation)
            item.insertText = completion.insertText
            item.range = range(document, completion.range)
            return item
          })
        },
      },
      ...TRIGGERS,
    ),
    vscode.languages.registerHoverProvider(SELECTOR, {
      provideHover(document, position) {
        const found = at(document, position)
        const markdown = found && hoverFor(found.context, found.project.info, found.project.docs, found.file)
        return markdown ? new vscode.Hover(new vscode.MarkdownString(markdown), range(document, found.context.range)) : undefined
      },
    }),
    vscode.languages.registerDefinitionProvider(SELECTOR, {
      provideDefinition(document, position) {
        const found = at(document, position)
        if (!found) return undefined
        const read = (file: string) => readText(join(found.project.root, file))
        const target = definitionFor(found.context, found.project.info, read, found.file)
        if (!target) return undefined
        const text = read(target.file) ?? ''
        return new vscode.Location(vscode.Uri.file(join(found.project.root, target.file)), positionIn(text, target.offset))
      },
    }),
  )
  registerDiagnostics(context, projects)
}

/**
 * Warnings for unknown rules, views and Live actions and properties, as the document changes and as the app's
 * information does; none until ide:info has answered.
 */
function registerDiagnostics(context: vscode.ExtensionContext, projects: Projects): void {
  const collection = vscode.languages.createDiagnosticCollection('orieljs')
  const pending = new Map<string, ReturnType<typeof setTimeout>>()

  const check = (document: vscode.TextDocument) => {
    const project = projects.forUri(document.uri)
    const file = project?.fileOf(document.uri)
    const enabled = vscode.workspace.getConfiguration('orieljs', document.uri).get('diagnostics.enabled', true)
    if (!project || !file || !enabled || vscode.languages.match(SELECTOR, document) === 0) {
      collection.delete(document.uri)
      return
    }
    const warnings = diagnosticsFor(document.getText(), file, project.info, project.complete)
    collection.set(
      document.uri,
      warnings.map((warning) => {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(document.positionAt(warning.range[0]), document.positionAt(warning.range[1])),
          warning.message,
          vscode.DiagnosticSeverity.Warning,
        )
        diagnostic.source = 'OrielJS'
        diagnostic.code = warning.code
        return diagnostic
      }),
    )
  }
  const later = (document: vscode.TextDocument) => {
    const key = document.uri.toString()
    clearTimeout(pending.get(key))
    pending.set(
      key,
      setTimeout(() => {
        pending.delete(key)
        check(document)
      }, 300),
    )
  }
  const checkAll = (project?: OrielProject) => {
    for (const document of vscode.workspace.textDocuments) if (!project || projects.forUri(document.uri) === project) check(document)
  }

  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidChangeTextDocument((event) => later(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => collection.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration('orieljs') && checkAll()),
    projects.onDidChange((project) => checkAll(project)),
    { dispose: () => pending.forEach((timer) => clearTimeout(timer)) },
  )
  checkAll()
}

/** The position of an offset in a file that isn't open. */
function positionIn(text: string, offset: number): vscode.Position {
  const before = text.slice(0, offset).split(/\r?\n/)
  return new vscode.Position(before.length - 1, before.at(-1)!.length)
}
