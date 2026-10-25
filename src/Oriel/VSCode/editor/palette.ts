import { join } from 'node:path'
import * as vscode from 'vscode'
import { commandLine, createdFiles, makeGenerators, shellLine } from '../core/commands'
import { DOCS_SITE, docsPages } from '../core/docs'
import type { IdeArgument, IdeCommand, IdeOption } from '../core/info'
import { readText, type OrielProject, type Projects } from './project'
import { describe } from './run'

/** The `oriel` CLI in the command palette: Make…, Run command…, and shortcuts that run in the OrielJS terminal. */
export function registerPalette(context: vscode.ExtensionContext, projects: Projects, output: vscode.OutputChannel): void {
  /** Runs `oriel <args>` in the app's OrielJS terminal (a terminal of its own for a server that keeps running). */
  const inTerminal = (project: OrielProject, args: string[], name = 'OrielJS') => {
    const title = projects.all().length > 1 ? `${name} (${project.folder.name})` : name
    const terminal = vscode.window.terminals.find((candidate) => candidate.name === title) ?? vscode.window.createTerminal({ name: title, cwd: project.root })
    terminal.show()
    terminal.sendText(shellLine([project.runtime, 'oriel', ...args], process.platform === 'win32' ? 'powershell' : 'posix'))
  }

  /** A command that runs the app's code: it needs an app, and a trusted workspace. */
  const command = (id: string, action: (project: OrielProject) => unknown) =>
    vscode.commands.registerCommand(`orieljs.${id}`, async () => {
      const project = await pickProject(projects)
      if (!project) return
      if (!vscode.workspace.isTrusted) {
        void vscode.window.showWarningMessage('OrielJS runs nothing from the app in a restricted workspace. Trust the workspace to run oriel commands.')
        return
      }
      return action(project)
    })

  context.subscriptions.push(
    command('make', (project) => make(project, output)),
    command('run', async (project) => {
      const commands = project.info.commands
      if (commands.length === 0) return needsInfo(project)
      const picked = await vscode.window.showQuickPick(
        commands.map((entry) => ({ label: entry.name, detail: entry.description, entry })),
        { title: 'OrielJS: Run command', placeHolder: 'The command to run', matchOnDetail: true },
      )
      const values = picked && (await askValues(picked.entry))
      if (values) inTerminal(project, commandLine(project.runtime, picked.entry.name, values).slice(2))
    }),
    command('migrate', (project) => inTerminal(project, ['migrate'])),
    command('migrateFresh', async (project) => {
      const answer = await vscode.window.showWarningMessage(`Drop every table of ${project.folder.name}'s database, migrate again and seed it?`, { modal: true }, 'Migrate fresh')
      if (answer) inTerminal(project, ['migrate:fresh', '--seed'])
    }),
    command('serve', (project) => inTerminal(project, ['serve', '--watch'], 'OrielJS: serve')),
    command('test', (project) => inTerminal(project, ['test'])),
    command('routeList', (project) => inTerminal(project, ['route:list'])),
    command('refresh', (project) => {
      if (!project.supported) return needsInfo(project)
      project.refresh()
      output.appendLine(`[${project.folder.name}] Reading the app again.`)
    }),
    vscode.commands.registerCommand('orieljs.openDocs', async () => {
      const project = projects.active() ?? projects.all()[0]
      const navigation = project && readText(join(project.root, 'node_modules/@orieljs/framework/docs/navigation.json'))
      const pages = navigation ? docsPages(navigation) : []
      if (pages.length === 0) return vscode.env.openExternal(vscode.Uri.parse(DOCS_SITE))
      const picked = await vscode.window.showQuickPick(
        pages.map((page) => ({ label: page.title, description: page.section, page })),
        { title: 'OrielJS: Open docs', placeHolder: 'A page of the docs', matchOnDescription: true },
      )
      if (picked) await vscode.env.openExternal(vscode.Uri.parse(`${DOCS_SITE}/${picked.page.slug}`))
    }),
    vscode.commands.registerCommand('orieljs.showOutput', () => output.show()),
  )
}

/** The app a command is for: the active editor's, the only one, or one the user picks. */
async function pickProject(projects: Projects): Promise<OrielProject | undefined> {
  const active = projects.active()
  if (active) return active
  const all = projects.all()
  if (all.length === 0) {
    void vscode.window.showInformationMessage('OrielJS found no Oriel app in this workspace (an oriel file beside a package.json with @orieljs/framework).')
    return undefined
  }
  const picked = await vscode.window.showQuickPick(
    all.map((project) => ({ label: project.folder.name, description: project.root, project })),
    { title: 'OrielJS', placeHolder: 'Which app?' },
  )
  return picked?.project
}

function needsInfo(project: OrielProject): void {
  const why = project.supported
    ? "OrielJS hasn't read the app yet, or couldn't: see the OrielJS output."
    : `This needs Oriel 0.1.0-alpha.9 or later (${project.folder.name} has ${project.version}).`
  void vscode.window.showInformationMessage(why)
}

/** **OrielJS: Make…**: a generator, its name and options, run with the app's runtime; the files it creates open. */
async function make(project: OrielProject, output: vscode.OutputChannel): Promise<void> {
  const generators = makeGenerators(project.info)
  if (generators.length === 0) return needsInfo(project)
  const picked = await vscode.window.showQuickPick(
    generators.map((generator) => ({ label: generator.name.replace(/^make:/, ''), description: generator.name, detail: generator.description, generator })),
    { title: 'OrielJS: Make', placeHolder: 'What to make', matchOnDetail: true },
  )
  if (!picked) return
  const values = await askValues(picked.generator)
  if (!values) return
  const args = commandLine(project.runtime, picked.generator.name, values)
  output.appendLine(`[${project.folder.name}] > ${shellLine(args)}`)
  try {
    const stdout = await project.oriel(args.slice(2))
    output.append(stdout)
    const files = createdFiles(stdout, project.root)
    for (const file of files) await vscode.window.showTextDocument(vscode.Uri.file(join(project.root, file)), { preview: false })
    if (files.length === 0) void vscode.window.showInformationMessage(stdout.trim().split('\n').at(-1) || `oriel ${picked.generator.name} made nothing.`)
  } catch (error) {
    const message = describe(error)
    output.appendLine(message)
    const answer = await vscode.window.showErrorMessage(`oriel ${picked.generator.name}: ${message.split('\n')[0]}`, 'Show output')
    if (answer) output.show()
  }
}

/** The arguments and options of a command, asked one by one; undefined when the user stops. */
async function askValues(
  command: Pick<IdeCommand, 'name' | 'arguments' | 'options'>,
): Promise<{ arguments: Record<string, string>; flags: string[]; options: Record<string, string> } | undefined> {
  const values = { arguments: {} as Record<string, string>, flags: [] as string[], options: {} as Record<string, string> }
  for (const argument of command.arguments) {
    const value = await askArgument(command.name, argument)
    if (value === undefined) return undefined
    values.arguments[argument.name] = value
  }
  if (command.options.length === 0) return values
  const picked = await vscode.window.showQuickPick(
    command.options.map((option) => ({ label: `--${option.name}`, description: option.shortcut ? `-${option.shortcut}` : undefined, detail: option.description, option })),
    { title: `oriel ${command.name}`, placeHolder: 'Options (none is fine)', canPickMany: true, matchOnDetail: true },
  )
  if (!picked) return undefined
  for (const { option } of picked) {
    if (option.mode === 'flag') {
      values.flags.push(option.shortcut && option.shortcut.length === 1 ? option.shortcut : option.name)
      continue
    }
    const value = await askOption(command.name, option)
    if (value === undefined) return undefined
    values.options[option.name] = value
  }
  return values
}

function askArgument(command: string, argument: IdeArgument): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    title: `oriel ${command}`,
    prompt: `${argument.name}${argument.description ? `: ${argument.description}` : ''}${argument.required ? '' : ' (optional)'}`,
    value: typeof argument.default === 'string' ? argument.default : '',
    validateInput: (value) => (argument.required && value.trim() === '' ? `${argument.name} is required.` : undefined),
  })
}

function askOption(command: string, option: IdeOption): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    title: `oriel ${command}`,
    prompt: `--${option.name}${option.description ? `: ${option.description}` : ''}`,
    value: typeof option.default === 'string' ? option.default : '',
  })
}
