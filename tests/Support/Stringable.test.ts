import { Collection } from '@orieljs/collections'
import { Str, Stringable } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

describe("Str.of() and Laravel's Stringable", () => {
  test('wraps any value as a string; null and undefined are empty', () => {
    expect(Str.of('Hello')).toBeInstanceOf(Stringable)
    expect(Str.of(42).toString()).toBe('42')
    expect(Str.of(null).toString()).toBe('')
    expect(Str.of(undefined).toString()).toBe('')
    expect(Str.of().isEmpty()).toBe(true)
  })

  test("chains Str's helpers, each returning a new Stringable", () => {
    const title = Str.of('  Café crème  ')
    expect(title.trim().slug().toString()).toBe('cafe-creme')
    expect(title.toString()).toBe('  Café crème  ')
    expect(Str.of('blog_post').studly().toString()).toBe('BlogPost')
    expect(Str.of('BlogPost').snake().toString()).toBe('blog_post')
    expect(Str.of('BlogPost').kebab().toString()).toBe('blog-post')
    expect(Str.of('blog post').camel().toString()).toBe('blogPost')
    expect(Str.of('hello world').title().toString()).toBe('Hello World')
    expect(Str.of('oriel').ucfirst().toString()).toBe('Oriel')
    expect(Str.of('Oriel').lcfirst().toString()).toBe('oriel')
    expect(Str.of('post').plural().toString()).toBe('posts')
    expect(Str.of('posts').singular().toString()).toBe('post')
    expect(Str.of('Ørsted').ascii().toString()).toBe('Orsted')
    expect(Str.of('a/b/c').after('/').toString()).toBe('b/c')
    expect(Str.of('a/b/c').afterLast('/').toString()).toBe('c')
    expect(Str.of('a/b/c').before('/').toString()).toBe('a')
    expect(Str.of('a/b/c').beforeLast('/').toString()).toBe('a/b')
    expect(Str.of('[x]').between('[', ']').toString()).toBe('x')
    expect(Str.of('The quick brown fox').limit(9).toString()).toBe('The quick...')
    expect(Str.of('path').start('/').finish('/').toString()).toBe('/path/')
  })

  test('append, prepend, lower, upper, replace and length', () => {
    expect(Str.of('Oriel').append(' ', 'rocks').prepend('> ').toString()).toBe('> Oriel rocks')
    expect(Str.of('ÉCOLE').lower().toString()).toBe('école')
    expect(Str.of('straße').upper().toString()).toBe('STRASSE')
    expect(Str.of('a-b-c').replace('-', '+').toString()).toBe('a+b+c')
    expect(Str.of('red green').replace(['red', 'green'], 'blue').toString()).toBe('blue blue')
    expect(Str.of('héllo 🎉').length()).toBe(7)
  })

  test('trim(), ltrim() and rtrim() remove whitespace and invisible characters, or the characters given', () => {
    expect(Str.of('​  hi ﻿\t').trim().toString()).toBe('hi')
    expect(Str.of('  hi  ').ltrim().toString()).toBe('hi  ')
    expect(Str.of('  hi  ').rtrim().toString()).toBe('  hi')
    expect(Str.of('/path/').trim('/').toString()).toBe('path')
    expect(Str.of('xxhixx').ltrim('x').rtrim('x').toString()).toBe('hi')
  })

  test('predicates', () => {
    expect(Str.of('Oriel').contains(['ri', 'zz'])).toBe(true)
    expect(Str.of('Oriel').startsWith('Or')).toBe(true)
    expect(Str.of('Oriel').endsWith(['el', 'x'])).toBe(true)
    expect(Str.of('admin/users').is('admin/*')).toBe(true)
    expect(Str.of('a').exactly('a')).toBe(true)
    expect(Str.of('a').exactly(Str.of('a'))).toBe(true)
    expect(Str.of('a').exactly('A')).toBe(false)
    expect(Str.of('').isEmpty()).toBe(true)
    expect(Str.of(' ').isNotEmpty()).toBe(true)
  })

  test("explode() gives a Collection; toInteger(), toFloat() and toBoolean() read the string as PHP does", () => {
    const parts = Str.of('a,b,c').explode(',')
    expect(parts).toBeInstanceOf(Collection)
    expect(parts.all()).toEqual(['a', 'b', 'c'])
    expect(Str.of('42abc').toInteger()).toBe(42)
    expect(Str.of('abc').toInteger()).toBe(0)
    expect(Str.of('3.5 kg').toFloat()).toBe(3.5)
    expect(Str.of('nope').toFloat()).toBe(0)
    for (const value of ['1', 'true', 'On', ' yes ']) expect(Str.of(value).toBoolean()).toBe(true)
    for (const value of ['0', 'false', 'off', 'no', '', 'maybe']) expect(Str.of(value).toBoolean()).toBe(false)
  })

  test('is a string wherever one is needed: value(), toString(), templates, JSON', () => {
    const name = Str.of('Ada')
    expect(name.value()).toBe('Ada')
    expect(`Hi ${name}`).toBe('Hi Ada')
    expect(String(name)).toBe('Ada')
    expect(JSON.stringify({ name })).toBe('{"name":"Ada"}')
  })
})

test('limit() counts characters, as Str.limit()', () => {
  expect(Str.of('Nice 😀 day').limit(6).toString()).toBe('Nice 😀...')
})
