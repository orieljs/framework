import { InvalidSignatureError, parseArgv, parseSignature, validateRequiredArguments } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

describe('parseSignature', () => {
  test('a bare name has no arguments or options', () => {
    const parsed = parseSignature('about')
    expect(parsed).toEqual({ name: 'about', arguments: [], options: [] })
  })

  test('namespaced names', () => {
    expect(parseSignature('make:controller {name}').name).toBe('make:controller')
  })

  test('required argument', () => {
    const [arg] = parseSignature('mail:send {user}').arguments
    expect(arg).toEqual({ name: 'user', description: '', required: true, variadic: false, default: undefined })
  })

  test('optional argument', () => {
    const [arg] = parseSignature('mail:send {user?}').arguments
    expect(arg).toMatchObject({ name: 'user', required: false, variadic: false })
  })

  test('argument with a default', () => {
    const [arg] = parseSignature('mail:send {queue=default}').arguments
    expect(arg).toEqual({ name: 'queue', description: '', required: false, variadic: false, default: 'default' })
  })

  test('required variadic argument', () => {
    const [arg] = parseSignature('mail:send {ids*}').arguments
    expect(arg).toEqual({ name: 'ids', description: '', required: true, variadic: true, default: undefined })
  })

  test('optional variadic argument', () => {
    const [arg] = parseSignature('mail:send {ids?*}').arguments
    expect(arg).toMatchObject({ name: 'ids', required: false, variadic: true })
  })

  test('argument with a description', () => {
    const [arg] = parseSignature('mail:send {user : The user id}').arguments
    expect(arg).toMatchObject({ name: 'user', description: 'The user id' })
  })

  test('boolean flag option', () => {
    const [opt] = parseSignature('migrate {--force}').options
    expect(opt).toEqual({ name: 'force', shortcut: undefined, description: '', mode: 'flag', default: false })
  })

  test('value option with no default is undefined', () => {
    const [opt] = parseSignature('mail:send {--queue=}').options
    expect(opt).toEqual({ name: 'queue', shortcut: undefined, description: '', mode: 'value', default: undefined })
  })

  test('value option with a default', () => {
    const [opt] = parseSignature('mail:send {--queue=default}').options
    expect(opt).toMatchObject({ name: 'queue', mode: 'value', default: 'default' })
  })

  test('array option', () => {
    const [opt] = parseSignature('mail:send {--id=*}').options
    expect(opt).toEqual({ name: 'id', shortcut: undefined, description: '', mode: 'array', default: [] })
  })

  test('shortcut + long name', () => {
    const [opt] = parseSignature('mail:send {--Q|queue=}').options
    expect(opt).toMatchObject({ name: 'queue', shortcut: 'Q', mode: 'value' })
  })

  test('option with a description', () => {
    const [opt] = parseSignature('mail:send {--queue= : The queue to use}').options
    expect(opt).toMatchObject({ name: 'queue', description: 'The queue to use' })
  })

  test('a full Laravel-style signature', () => {
    const parsed = parseSignature('mail:send {user} {--Q|queue=default : The queue} {--id=*} {--force}')
    expect(parsed.name).toBe('mail:send')
    expect(parsed.arguments).toEqual([
      { name: 'user', description: '', required: true, variadic: false, default: undefined },
    ])
    expect(parsed.options).toEqual([
      { name: 'queue', shortcut: 'Q', description: 'The queue', mode: 'value', default: 'default' },
      { name: 'id', shortcut: undefined, description: '', mode: 'array', default: [] },
      { name: 'force', shortcut: undefined, description: '', mode: 'flag', default: false },
    ])
  })

  test('an empty signature throws', () => {
    expect(() => parseSignature('')).toThrow(InvalidSignatureError)
  })

  test('a malformed argument throws', () => {
    expect(() => parseSignature('foo {bad name}')).toThrow(InvalidSignatureError)
  })
})

describe('parseArgv', () => {
  const sig = parseSignature('mail:send {user} {ids*} {--Q|queue=default} {--id=*} {--force}')

  test('positional arguments fill in order, variadic collects the remainder', () => {
    const input = parseArgv(['bob', '1', '2', '3'], sig)
    expect(input.arguments).toEqual({ user: 'bob', ids: ['1', '2', '3'] })
  })

  test('--name=value', () => {
    const input = parseArgv(['bob', '--queue=high'], sig)
    expect(input.options).toEqual({ queue: 'high' })
  })

  test('--name value takes the next token as the value (Symfony ArgvInput)', () => {
    const input = parseArgv(['bob', '--queue', 'high'], sig)
    expect(input.options).toEqual({ queue: 'high' })
    expect(input.arguments.ids).toEqual([])
  })

  test('a value option followed by another option, or by nothing, keeps its default', () => {
    expect(parseArgv(['bob', '--queue', '--force'], sig).options).toEqual({ force: true })
    expect(parseArgv(['bob', '--queue'], sig).options).toEqual({})
  })

  test('a shortcut and an array option can take a separate value too', () => {
    expect(parseArgv(['bob', '-Q', 'high', '--id', '1', '--id', '2'], sig).options).toEqual({
      queue: 'high',
      id: ['1', '2'],
    })
  })

  test('a bare flag is true', () => {
    expect(parseArgv(['bob', '--force'], sig).options).toEqual({ force: true })
  })

  test('shortcut with an inline value', () => {
    expect(parseArgv(['bob', '-Qhigh'], sig).options).toEqual({ queue: 'high' })
  })

  test('repeated array options accumulate', () => {
    const input = parseArgv(['bob', '--id=1', '--id=2'], sig)
    expect(input.options).toEqual({ id: ['1', '2'] })
  })

  test('-- stops option parsing', () => {
    const input = parseArgv(['bob', '--', '--force'], sig)
    expect(input.arguments.ids).toEqual(['--force'])
    expect(input.options).toEqual({})
  })

  test('extra positional arguments throw, naming the expected arguments', () => {
    const two = parseSignature('copy {from} {to?}')
    expect(() => parseArgv(['a', 'b', 'c'], two)).toThrow('Too many arguments, expected arguments "from" "to".')
    expect(() => parseArgv(['a'], parseSignature('noop'))).toThrow('No arguments expected, got "a".')
  })

  test('a trailing variadic argument absorbs every extra positional', () => {
    expect(() => parseArgv(['bob', '1', '2', '3', '4'], sig)).not.toThrow()
  })

  test('unknownAsArguments keeps unknown tokens as positionals', () => {
    const signature = parseSignature('test {args?*} {--filter=}')
    expect(parseArgv(['--coverage', 'a', '-t', 'x', '--filter=F', '--reporter=dot'], signature, { unknownAsArguments: true })).toEqual({
      arguments: { args: ['--coverage', 'a', '-t', 'x', '--reporter=dot'] },
      options: { filter: 'F' },
    })
  })

  test('an unknown long option throws', () => {
    expect(() => parseArgv(['bob', '--bogus'], sig)).toThrow(InvalidSignatureError)
  })

  test('an unknown shortcut throws', () => {
    expect(() => parseArgv(['bob', '-Z'], sig)).toThrow(InvalidSignatureError)
  })

  describe('combined shortcut flags (Symfony -mfc expansion)', () => {
    const combo = parseSignature('make:model {name} {--m|migration} {--f|factory} {--c|controller} {--Q|queue=}')

    test('-mfc expands to three flags', () => {
      const input = parseArgv(['Post', '-mfc'], combo)
      expect(input.options).toEqual({ migration: true, factory: true, controller: true })
    })

    test('a later shortcut character that is a value option takes the rest as its value', () => {
      const input = parseArgv(['Post', '-mQhigh'], combo)
      expect(input.options).toEqual({ migration: true, queue: 'high' })
    })

    test('an unknown shortcut character among combined flags throws', () => {
      expect(() => parseArgv(['Post', '-mZc'], combo)).toThrow(InvalidSignatureError)
    })
  })
})

describe('validateRequiredArguments', () => {
  const sig = parseSignature('mail:send {user} {ids*}')

  test('passes when every required argument and required variadic is present', () => {
    expect(() => validateRequiredArguments(sig, { arguments: { user: 'bob', ids: ['1'] }, options: {} })).not.toThrow()
  })

  test('throws naming the missing argument', () => {
    expect(() => validateRequiredArguments(sig, { arguments: {}, options: {} })).toThrow(/user/)
  })

  test('a required variadic with zero values throws', () => {
    expect(() => validateRequiredArguments(sig, { arguments: { user: 'bob' }, options: {} })).toThrow(/ids/)
  })
})
