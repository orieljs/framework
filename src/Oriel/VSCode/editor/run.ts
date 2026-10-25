import { execFile } from 'node:child_process'
import { IdeInfoError } from '../core/info'

/** Runs a program in `cwd` without a shell; resolves with stdout, rejects with an error that has stderr. */
export function run(command: string, args: string[], cwd: string, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd, timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }, windowsHide: true },
      (error, stdout, stderr) => (error ? reject(Object.assign(error, { stdout, stderr })) : resolve(stdout)),
    )
  })
}

/** What went wrong running `oriel`, for the output channel and a tooltip. */
export function describe(error: unknown): string {
  if (error instanceof IdeInfoError) return error.message
  const failure = error as { code?: unknown; killed?: boolean; stderr?: string; stdout?: string; message?: string; path?: string }
  if (failure.code === 'ENOENT') return `${failure.path ?? 'The runtime'} was not found on the PATH.`
  if (failure.killed) return 'It took too long and was stopped.'
  const stderr = failure.stderr?.trim()
  return stderr || failure.stdout?.trim() || failure.message || String(error)
}
