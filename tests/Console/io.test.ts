import { PassThrough } from 'node:stream'
import { BufferedConsoleOutput, ConsoleAbortedError, NodeConsoleInput, QueuedConsoleInput } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

describe('BufferedConsoleOutput', () => {
  test('separates stdout and stderr, and combines them', () => {
    const output = new BufferedConsoleOutput()
    output.write('hello\n')
    output.writeError('oops\n')
    expect(output.stdout).toBe('hello\n')
    expect(output.stderr).toBe('oops\n')
    expect(output.combined).toBe('hello\noops\n')
  })
})

describe('QueuedConsoleInput', () => {
  test('answers questions in order', async () => {
    const input = new QueuedConsoleInput(['bob', 'yes'])
    await expect(input.question('name?')).resolves.toBe('bob')
    await expect(input.question('sure?')).resolves.toBe('yes')
  })

  test('throws once it runs out of answers', async () => {
    const input = new QueuedConsoleInput([])
    await expect(input.question('name?')).rejects.toThrow(/ran out of answers/)
  })
})

describe('NodeConsoleInput', () => {
  test('keeps every piped line across prompts, even when they all arrive at once', async () => {
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    let prompts = ''
    stdout.on('data', (chunk: Buffer) => (prompts += chunk.toString()))
    const input = new NodeConsoleInput(stdin, stdout)
    stdin.end('first\nsecond\n')
    await expect(input.question('One? ')).resolves.toBe('first')
    await expect(input.question('Two? ')).resolves.toBe('second')
    input.close()
    expect(prompts).toContain('One? ')
    expect(prompts).toContain('Two? ')
  })

  test('rejects once the input has ended and no lines are left', async () => {
    const stdin = new PassThrough()
    const input = new NodeConsoleInput(stdin, new PassThrough())
    stdin.end('only\n')
    await expect(input.question('One? ')).resolves.toBe('only')
    await expect(input.question('Two? ')).rejects.toThrow('Aborted.')
    input.close()
  })

  /** A terminal, as far as readline can tell: raw mode does nothing, and everything shown on the screen is kept. */
  function fakeTerminal() {
    const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => stdin })
    const stdout = new PassThrough()
    let screen = ''
    stdout.on('data', (chunk: Buffer) => (screen += chunk.toString()))
    return { stdin, stdout, screen: () => screen, input: new NodeConsoleInput(stdin, stdout) }
  }

  test('a hidden question in a terminal shows the prompt but not what is typed', async () => {
    const { stdin, input, screen } = fakeTerminal()

    const answer = input.question('Password: ', { hidden: true })
    stdin.write('hunter2\r')

    await expect(answer).resolves.toBe('hunter2')
    input.close()
    expect(screen()).toContain('Password: ')
    expect(screen()).not.toContain('hunter2')
    expect(screen().replace('Password: ', '').trim()).toBe('')
  })

  test('a question after a hidden one echoes again', async () => {
    const { stdin, input, screen } = fakeTerminal()

    const secret = input.question('Password: ', { hidden: true })
    stdin.write('hunter2\r')
    await secret
    const name = input.question('Name: ')
    stdin.write('Ada\r')

    await expect(name).resolves.toBe('Ada')
    input.close()
    expect(screen()).toContain('Name: ')
    expect(screen()).toContain('Ada')
    expect(screen()).not.toContain('hunter2')
  })

  test('the up arrow at a later question never brings a hidden answer back', async () => {
    const { stdin, input, screen } = fakeTerminal()

    const secret = input.question('Password: ', { hidden: true })
    stdin.write('hunter2\r')
    await secret
    const name = input.question('Name: ')
    stdin.write('\u001b[A')
    stdin.write('\r')

    await expect(name).resolves.not.toBe('hunter2')
    input.close()
    expect(screen()).not.toContain('hunter2')
  })

  test('a hidden question moves to the next line, so the next output starts clean', async () => {
    const { stdin, input, screen } = fakeTerminal()

    const answer = input.question('Password: ', { hidden: true })
    stdin.write('hunter2\r')
    await answer
    input.close()

    expect(screen().split('Password: ')[1]).toContain('\n')
  })

  test('piped lines that arrive together answer a hidden question and the next one', async () => {
    const stdin = new PassThrough()
    const input = new NodeConsoleInput(stdin, new PassThrough())
    stdin.write('first\nsecond\n')

    await expect(input.question('Secret: ', { hidden: true })).resolves.toBe('first')
    await expect(input.question('Name: ')).resolves.toBe('second')
    input.close()
  })

  test('Ctrl-C at a hidden question rejects with ConsoleAbortedError', async () => {
    const { stdin, input } = fakeTerminal()

    const answer = input.question('Password: ', { hidden: true })
    stdin.write('\u0003')

    await expect(answer).rejects.toBeInstanceOf(ConsoleAbortedError)
    input.close()
  })

  test('Ctrl-C at an ordinary question rejects too', async () => {
    const { stdin, input } = fakeTerminal()

    const answer = input.question('Name: ')
    stdin.write('\u0003')

    await expect(answer).rejects.toBeInstanceOf(ConsoleAbortedError)
    input.close()
  })
})
