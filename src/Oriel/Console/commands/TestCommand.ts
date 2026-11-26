import { spawn } from 'node:child_process'
import { Command } from '../Command'

export interface SpawnResult {
  on(event: 'exit', listener: (code: number | null) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
}
export type Spawner = (command: string, args: string[]) => SpawnResult

const defaultSpawner: Spawner = (command, args) =>
  spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })

export class TestCommand extends Command {
  /** Paths and options Oriel doesn't know are passed on to vitest (`oriel test --coverage`), as is everything after `--`. */
  override readonly signature = 'test {args?*} {--filter=}'
  override description = 'Run the test suite'

  constructor(
    private readonly spawner: Spawner = defaultSpawner,
    /** Whether `oriel` itself runs on Bun: then Vitest does too, as a Bun app has no Node-only drivers. */
    private readonly onBun: () => boolean = () => typeof process.versions.bun === 'string',
  ) {
    super()
    this.ignoreValidationErrors()
  }

  override handle(): Promise<number> {
    const args = ['vitest', 'run']
    const filter = this.option('filter')
    if (typeof filter === 'string') args.push('--testNamePattern', filter)
    const extra = this.argument('args')
    if (Array.isArray(extra)) args.push(...extra)
    return new Promise((resolve) => {
      const child = this.onBun() ? this.spawner('bun', ['--bun', ...args]) : this.spawner('npx', args)
      child.on('error', (error: Error) => {
        this.error(error.message)
        resolve(1)
      })
      child.on('exit', (code) => resolve(code ?? 1))
    })
  }
}
