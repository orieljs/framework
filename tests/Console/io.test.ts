import { PassThrough } from 'node:stream'
import { BufferedConsoleOutput, NodeConsoleInput, QueuedConsoleInput } from '@orieljs/console'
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
})
