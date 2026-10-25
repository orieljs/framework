import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import * as vscode from 'vscode'
import { typesToRun } from '../core/commands'
import { ruleDocs } from '../core/docs'
import { fallbackInfo } from '../core/fallback'
import { parseIdeInfo, supportsIdeInfo, type IdeInfo } from '../core/info'
import { detectRuntime, isOrielApp } from '../core/project'
import { initialState, nextState, type ProjectState } from '../core/state'
import { Coalescer } from '../core/watch'
import { describe, run } from './run'
import { generateTypes } from './types'

/** Files whose change can change what ide:info says: config, the .env files, routes, Live components, views, pages. */
const INFO_SOURCES = /^(config\/|\.env|routes\/|app\/Live\/|resources\/views\/|resources\/js\/pages\/|package\.json$)/

/** The pause after the last change before ide:info or a types command runs. */
const SETTLE_MS = 800

/**
 * One Oriel app of the workspace: what `oriel ide:info` said last (in a trusted workspace), what its files say, its
 * installed framework's version and rule docs, and the watcher that keeps them and the generated types fresh.
 */
export class OrielProject implements vscode.Disposable {
  state: ProjectState = initialState
  typesRunning = 0
  typesError: string | undefined
  readonly version: string | undefined
  readonly docs: Map<string, { markdown: string; anchor: string }>
  private fallback: IdeInfo
  private readonly coalescer = new Coalescer(SETTLE_MS)
  private readonly changed = new vscode.EventEmitter<void>()
  private readonly watcher: vscode.FileSystemWatcher
  readonly onDidChange = this.changed.event

  constructor(
    readonly folder: vscode.WorkspaceFolder,
    readonly root: string,
    readonly output: vscode.OutputChannel,
  ) {
    const framework = join(root, 'node_modules/@orieljs/framework')
    this.version = readJson<{ version?: string }>(join(framework, 'package.json'))?.version
    this.docs = ruleDocs(readText(join(framework, 'docs/validation.md')) ?? '')
    this.fallback = this.readFallback()
    this.watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(root), '{config/**,routes/**,app/**,resources/**,.env*,package.json}'),
    )
    for (const event of [this.watcher.onDidChange, this.watcher.onDidCreate, this.watcher.onDidDelete]) event((uri) => this.fileChanged(uri))
  }

  /** What completions, hovers and warnings use: ide:info's answer when there is one, else what the files give. */
  get info(): IdeInfo {
    return this.state.info ?? this.fallback
  }

  /** Whether `info` came from ide:info (the files alone give no config, routes, actions or properties). */
  get complete(): boolean {
    return this.state.info !== undefined
  }

  /** Whether the app's framework has ide:info (an unknown version is tried). */
  get supported(): boolean {
    return this.version === undefined || supportsIdeInfo(this.version)
  }

  get runtime(): 'node' | 'bun' {
    const setting = vscode.workspace.getConfiguration('orieljs', this.folder.uri).get<'auto' | 'node' | 'bun'>('runtime', 'auto')
    const scripts = readJson<{ scripts?: Record<string, string> }>(join(this.root, 'package.json'))?.scripts ?? {}
    return detectRuntime(safeList(this.root), scripts, setting === 'auto' ? undefined : setting)
  }

  /** Whether the app has Inertia pages, for inertia:types. */
  get hasInertia(): boolean {
    return this.state.info ? this.state.info.inertia !== null : existsSync(join(this.root, 'resources/js/pages'))
  }

  /** The document's path relative to the app, with `/`, or undefined when it is outside the app. */
  fileOf(uri: vscode.Uri): string | undefined {
    const file = relative(this.root, uri.fsPath)
    return file === '' || file.startsWith('..') || file.startsWith(`node_modules${sep}`) ? undefined : file.split(sep).join('/')
  }

  /** Reads the app again after a pause: ide:info in a trusted workspace when the framework has it. */
  refresh(): void {
    this.coalescer.schedule('ide:info', () => this.readInfo())
  }

  /** Runs `oriel <command>` with the app's runtime; resolves with its stdout, rejects with what went wrong. */
  oriel(args: string[], timeout = 60_000): Promise<string> {
    return run(this.runtime, ['oriel', ...args], this.root, timeout)
  }

  notify(): void {
    this.changed.fire()
  }

  dispose(): void {
    this.coalescer.dispose()
    this.watcher.dispose()
    this.changed.dispose()
  }

  private async readInfo(): Promise<void> {
    if (!vscode.workspace.isTrusted || !this.supported) return
    const started = Date.now()
    try {
      const info = parseIdeInfo(await this.oriel(['ide:info'], 20_000))
      this.state = nextState(this.state, { ok: true, info })
      this.output.appendLine(
        `[${this.folder.name}] Read the app (Oriel ${info.oriel.version} on ${info.oriel.runtime}) in ${Date.now() - started} ms: ` +
          `${info.rules.length} rules, ${info.config.length} config keys, ${info.views.length} views, ${info.live.length} Live components, ${info.routes.length} routes.`,
      )
    } catch (error) {
      const message = describe(error)
      this.state = nextState(this.state, { ok: false, error: message })
      this.output.appendLine(`[${this.folder.name}] oriel ide:info failed${this.state.info ? ' (the last information stays in use)' : ''}:\n${message}`)
    }
    this.changed.fire()
  }

  private fileChanged(uri: vscode.Uri): void {
    const file = this.fileOf(uri)
    if (!file) return
    if (INFO_SOURCES.test(file)) {
      this.fallback = this.readFallback()
      this.changed.fire()
      this.refresh()
    }
    if (!vscode.workspace.isTrusted || !vscode.workspace.getConfiguration('orieljs', this.folder.uri).get('types.autoGenerate', true)) return
    for (const command of typesToRun(file, this.hasInertia)) this.coalescer.schedule(command, () => generateTypes(this, command))
  }

  private readFallback(): IdeInfo {
    return fallbackInfo({
      root: this.root,
      version: this.version,
      runtime: this.runtime,
      views: safeList(join(this.root, 'resources/views'), true),
      live: safeList(join(this.root, 'app/Live'), true),
      env: readText(join(this.root, '.env')),
      example: readText(join(this.root, '.env.example')),
      docs: this.docs,
    })
  }
}

/**
 * The Oriel apps of the workspace, one per folder (the folder, or `orieljs.appPath` inside it), and the status bar
 * item that shows the active one.
 */
export class Projects implements vscode.Disposable {
  private readonly projects = new Map<string, OrielProject>()
  private readonly statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50)
  private readonly disposables: vscode.Disposable[] = []
  private readonly changed = new vscode.EventEmitter<OrielProject>()
  readonly onDidChange = this.changed.event

  constructor(
    private readonly context: vscode.ExtensionContext,
    readonly output: vscode.OutputChannel,
  ) {
    this.statusBar.command = 'orieljs.showOutput'
    this.disposables.push(
      this.statusBar,
      this.changed,
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.scan()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('orieljs.appPath') || event.affectsConfiguration('orieljs.runtime')) this.scan(true)
        if (event.affectsConfiguration('orieljs')) this.showStatus()
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => {
        for (const project of this.projects.values()) project.refresh()
        this.showStatus()
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.showStatus()),
    )
    this.scan()
  }

  all(): OrielProject[] {
    return [...this.projects.values()]
  }

  /** The app a file belongs to. */
  forUri(uri: vscode.Uri): OrielProject | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(uri)
    const project = folder && this.projects.get(folder.uri.toString())
    return project?.fileOf(uri) !== undefined ? project : undefined
  }

  /** The app of the active editor, else the only one. */
  active(): OrielProject | undefined {
    const editor = vscode.window.activeTextEditor
    return (editor && this.forUri(editor.document.uri)) ?? (this.projects.size === 1 ? this.all()[0] : undefined)
  }

  dispose(): void {
    for (const project of this.projects.values()) project.dispose()
    this.projects.clear()
    for (const disposable of this.disposables) disposable.dispose()
  }

  private scan(again = false): void {
    const seen = new Set<string>()
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const key = folder.uri.toString()
      const appPath = vscode.workspace.getConfiguration('orieljs', folder.uri).get<string>('appPath', '')
      const root = join(folder.uri.fsPath, appPath)
      if (!isOrielApp(readJson(join(root, 'package.json')), existsSync(join(root, 'oriel')))) continue
      seen.add(key)
      const existing = this.projects.get(key)
      if (existing && existing.root === root && !again) continue
      existing?.dispose()
      const project = new OrielProject(folder, root, this.output)
      this.projects.set(key, project)
      project.onDidChange(() => {
        this.changed.fire(project)
        this.showStatus()
      })
      this.noticeOldFramework(project)
      project.refresh()
    }
    for (const [key, project] of this.projects) {
      if (seen.has(key)) continue
      project.dispose()
      this.projects.delete(key)
    }
    void vscode.commands.executeCommand('setContext', 'orieljs.hasApp', this.projects.size > 0)
    for (const project of this.projects.values()) this.changed.fire(project)
    this.showStatus()
  }

  /** Once per app: completions from the app need ide:info, which arrived in 0.1.0-alpha.9. */
  private noticeOldFramework(project: OrielProject): void {
    if (project.supported) return
    const key = `orieljs.oldFrameworkNotice:${project.root}`
    if (this.context.globalState.get(key)) return
    void this.context.globalState.update(key, true)
    void vscode.window.showInformationMessage(
      `OrielJS needs Oriel 0.1.0-alpha.9 or later for completions from your app (${project.folder.name} has ${project.version}). ` +
        'Rule names and docs, views and Live components from your files, and snippets work as they are.',
    )
  }

  private showStatus(): void {
    const project = this.active()
    if (!project) {
      this.statusBar.hide()
      return
    }
    const autoTypes = vscode.workspace.getConfiguration('orieljs', project.folder.uri).get('types.autoGenerate', true)
    const [text, tooltip] = !vscode.workspace.isTrusted
      ? ['$(shield) OrielJS', 'Restricted mode: OrielJS runs nothing from your app. Rule names and docs come from the installed framework, views and Live components from your files.']
      : !project.supported
        ? ['$(info) OrielJS', `Oriel ${project.version}: completions from your app need 0.1.0-alpha.9 or later.`]
        : project.state.status === 'failed' || project.state.status === 'stale'
          ? ["$(warning) OrielJS: couldn't read the app", `${project.state.error ?? ''}\n\nClick for the OrielJS output.`]
          : project.typesRunning > 0
            ? ['$(sync~spin) OrielJS: generating types…', 'route:types and inertia:types are running.']
            : project.typesError
              ? ["$(warning) OrielJS: couldn't generate types", `${project.typesError}\n\nClick for the OrielJS output.`]
              : project.state.status === 'idle'
                ? ['$(sync~spin) OrielJS: reading the app…', 'oriel ide:info is running.']
                : [autoTypes ? '$(check) OrielJS: types up to date' : '$(check) OrielJS', `Oriel ${project.info.oriel.version} on ${project.info.oriel.runtime}`]
    this.statusBar.text = text
    this.statusBar.tooltip = tooltip
    this.statusBar.show()
  }
}

export function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

function readJson<T = unknown>(path: string): T | undefined {
  const text = readText(path)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text) as T
  } catch {
    return undefined
  }
}

/** A folder's entries (recursive: relative file paths), or none when it doesn't exist. */
function safeList(dir: string, recursive = false): string[] {
  try {
    return readdirSync(dir, { recursive, encoding: 'utf8' })
  } catch {
    return []
  }
}
