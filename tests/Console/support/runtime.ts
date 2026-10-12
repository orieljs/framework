import { spawn } from 'node:child_process'
import { join } from 'node:path'

/** The framework repository: `tsx` and the `oriel-source` packages resolve from here. */
export const ROOT = join(import.meta.dirname, '..', '..', '..')

/**
 * How to start a TypeScript entry on the runtime running the tests: Bun runs it as is, Node through tsx. Both read
 * the framework from its sources (the `oriel-source` export condition), as the test suite does.
 */
export function entryCommand(entry: string, args: string[] = []): [command: string, args: string[]] {
  const conditions = '--conditions=oriel-source'
  if (process.versions.bun !== undefined) return [process.execPath, [conditions, entry, ...args]]
  return [process.execPath, [conditions, '--import', 'tsx', entry, ...args]]
}

export interface RunResult {
  /** The child's process id. */
  pid: number | undefined
  status: number | null
  stdout: string
  stderr: string
}

/** Runs an entry in a child process and resolves when it has exited, with its exit code and output. */
export function runEntry(entry: string, args: string[], env: Record<string, string> = {}, timeoutMs = 60_000): Promise<RunResult> {
  const [command, argv] = entryCommand(entry, args)
  return new Promise((resolve, reject) => {
    const child = spawn(command, argv, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`${entry} ${args.join(' ')} did not exit within ${timeoutMs} ms.\n${stdout}\n${stderr}`))
    }, timeoutMs)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (status) => {
      clearTimeout(timer)
      resolve({ pid: child.pid, status, stdout, stderr })
    })
  })
}
