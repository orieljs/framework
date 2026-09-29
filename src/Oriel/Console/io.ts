import type { Interface } from 'node:readline'

export interface ConsoleOutput {
  write(text: string): void
  writeError(text: string): void
}

/** Resolves with the line typed, without the trailing newline. */
export interface ConsoleInput {
  question(prompt: string): Promise<string>
  /** Releases whatever the input holds open (stdin), once the outermost command has finished. */
  close?(): void
}

/** The input/output pair a command runs with. */
export interface ConsoleIo {
  input: ConsoleInput
  output: ConsoleOutput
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
 * `close()` releases stdin so the process can exit; the next prompt opens a fresh interface.
 */
export class NodeConsoleInput implements ConsoleInput {
  private rl: Interface | undefined
  private lines: string[] = []
  private waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = []
  private ended = false

  constructor(
    private readonly input: NodeJS.ReadableStream = process.stdin,
    private readonly output: NodeJS.WritableStream = process.stdout,
  ) {}

  async question(prompt: string): Promise<string> {
    const rl = await this.open()
    if (this.ended) {
      this.output.write(prompt)
    } else {
      rl.setPrompt(prompt)
      rl.prompt()
    }
    const line = this.lines.shift()
    if (line !== undefined) return line
    if (this.ended) throw new Error('Aborted.')
    return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }))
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
    const rl = createInterface({ input: this.input, output: this.output })
    rl.on('line', (line) => {
      const next = this.waiting.shift()
      if (next) next.resolve(line)
      else this.lines.push(line)
    })
    rl.on('close', () => {
      if (this.rl !== rl) return
      this.ended = true
      for (const { reject } of this.waiting.splice(0)) reject(new Error('Aborted.'))
    })
    this.rl = rl
    return rl
  }
}

/** Feeds pre-recorded answers to ask()/confirm()/choice()/secret() in tests, without a TTY. */
export class QueuedConsoleInput implements ConsoleInput {
  private readonly queue: string[]
  constructor(answers: string[] = []) {
    this.queue = [...answers]
  }
  async question(_prompt: string): Promise<string> {
    if (this.queue.length === 0) throw new Error('QueuedConsoleInput ran out of answers.')
    return this.queue.shift()!
  }
}
