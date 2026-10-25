import * as vscode from 'vscode'
import { registerPalette } from './palette'
import { Projects } from './project'
import { registerProviders } from './providers'

/** Called by VS Code in a folder with an `oriel` file. */
export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('OrielJS')
  const projects = new Projects(context, output)
  context.subscriptions.push(output, projects)
  registerProviders(context, projects)
  registerPalette(context, projects, output)
}

export function deactivate(): void {}
