import type { OrielProject } from './project'
import { describe } from './run'

/**
 * Runs `oriel route:types` or `oriel inertia:types` for an app (the Coalescer runs one at a time, once changes settle),
 * with the status bar saying so, and the output channel what went wrong.
 */
export async function generateTypes(project: OrielProject, command: 'route:types' | 'inertia:types'): Promise<void> {
  project.typesRunning++
  project.notify()
  try {
    await project.oriel([command])
    project.typesError = undefined
  } catch (error) {
    project.typesError = `oriel ${command}: ${describe(error)}`
    project.output.appendLine(`[${project.folder.name}] ${project.typesError}`)
  } finally {
    project.typesRunning--
    project.notify()
  }
}
