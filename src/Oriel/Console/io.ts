import type { Interface } from 'node:readline'
import { Writable } from 'node:stream'

export interface ConsoleOutput {
  write(text: string): void
  writeError(text: string): void
}

/** Ctrl-C at a question, or the input ending with no answer left. The kernel exits 130 for it. */
export class ConsoleAbortedError extends Error {
  override readonly name = 'ConsoleAbortedError'

  constructor() {
    super('Aborted.')
  }
}

/** Resolves with the line typed, without the trailing newline. */
export interface ConsoleInput {
  /** `hidden` keeps the answer off the screen, in a terminal. */
  question(prompt: string, options?: { hidden?: boolean }): Promise<string>
  /** Releases whatever the input holds open (stdin), once the outermost command has finished. */
  close?(): void
}

/** The input/output pair a command runs with, and how: `-n` (no questions) and `-q`/`-v` (how much it prints). */
export interface ConsoleIo {
  input: ConsoleInput
  output: ConsoleOutput
  /** False with -n/--no-interaction. Default: true. */
  interactive?: boolean
  /** -1 with -q, 1–3 with -v/-vv/-vvv. Default: 0. */
  verbosity?: number
}

export class NodeConsoleOutput implements ConsoleOutput {
  write(text: string): void {
    process.stdout.write(text)
  }
  writeError(text: string): void {
    process.stderr.write(text)
  }
}

export class BufferedConsoleOutput implements ConsoleOutput {
  private out = ''
  private err = ''
  write(text: string): void {
    this.out += text
  }
  writeError(text: string): void {
    this.err += text
  }
  get stdout(): string {
    return this.out
  }
  get stderr(): string {
    return this.err
  }
  get combined(): string {
    return this.out + this.err
  }
}

/**
 * Reads answers from stdin through one readline interface, created on the first prompt and reused after that, so
 * piped input that arrives all at once keeps every line. Lines read ahead of a prompt are queued for the next one.
 * Hidden questions use the same interface, because a second reader on stdin would be echoed by the first: readline
 * writes through an output that can be muted while the answer is typed. `close()` releases stdin so the process can
 * exit; the next prompt opens a fresh interface.
 */
export class NodeConsoleInput implements ConsoleInput {
  private rl: Interface | undefined
  private lines: string[] = []
  private waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = []
  private ended = false
  private muted = false

  constructor(
    private readonly input: NodeJS.ReadableStream = process.stdin,
    private readonly output: NodeJS.WritableStream = process.stdout,
  ) {}

  async question(prompt: string, options: { hidden?: boolean } = {}): Promise<string> {
    const rl = await this.open()
    const hide = options.hidden === true && this.isTerminal() && !this.ended
    if (this.ended) {
      this.output.write(prompt)
    } else if (hide) {
      this.output.write(prompt)
      this.muted = true
      rl.setPrompt('')
      rl.prompt()
    } else {
      rl.setPrompt(prompt)
      rl.prompt()
    }
    try {
      const line = this.lines.shift()
      if (line !== undefined) return line
      if (this.ended) throw new ConsoleAbortedError()
      return await new Promise<string>((resolve, reject) => this.waiting.push({ resolve, reject }))
    } finally {
      if (hide) {
        this.muted = false
        // The Enter that ended the answer was muted with it.
        this.output.write('\n')
      }
    }
  }

  close(): void {
    const rl = this.rl
    this.rl = undefined
    rl?.close()
    this.lines = []
    this.ended = false
  }

  private async open(): Promise<Interface> {
    if (this.rl) return this.rl
    const { createInterface } = await import('node:readline')
    if (this.rl) return this.rl
    // No history: the up arrow would otherwise bring a hidden answer back onto the screen.
    const rl = createInterface({ input: this.input, output: this.screen(), terminal: this.isTerminal(), historySize: 0 })
    // In a terminal readline only reports Ctrl-C; without a listener it would just pause and leave the question waiting.
    rl.on('SIGINT', () => rl.close())
    rl.on('line', (line) => {
      const next = this.waiting.shift()
      if (next) next.resolve(line)
      else this.lines.push(line)
    })
    rl.on('close', () => {
      if (this.rl !== rl) return
      this.ended = true
      for (const { reject } of this.waiting.splice(0)) reject(new ConsoleAbortedError())
    })
    this.rl = rl
    return rl
  }

  private isTerminal(): boolean {
    return (this.input as NodeJS.ReadableStream & { isTTY?: boolean }).isTTY === true
  }

  /** What readline writes to: the real output, unless muted, with the width it wraps long lines at. */
  private screen(): Writable {
    const screen = new Writable({
      write: (chunk: Buffer | string, _encoding, done) => {
        if (!this.muted) this.output.write(chunk)
        done()
      },
    })
    Object.defineProperty(screen, 'columns', { get: () => (this.output as NodeJS.WritableStream & { columns?: number }).columns })
    return screen
  }
}

/** Feeds pre-recorded answers to ask()/confirm()/choice()/secret() in tests, without a TTY. */
export class QueuedConsoleInput implements ConsoleInput {
  private readonly queue: string[]
  constructor(answers: string[] = []) {
    this.queue = [...answers]
  }
  async question(_prompt: string, _options?: { hidden?: boolean }): Promise<string> {
    if (this.queue.length === 0) throw new Error('QueuedConsoleInput ran out of answers.')
    return this.queue.shift()!
  }
}
