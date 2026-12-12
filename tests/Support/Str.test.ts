import { Str } from '@orieljs/support'
import { expect, test } from 'vitest'

test.each([
  ['studly', 'blog_post-title', 'BlogPostTitle'],
  ['camel', 'blog_post-title', 'blogPostTitle'],
  ['snake', 'BlogPostTitle', 'blog_post_title'],
  ['snake', 'blogPost', 'blog_post'],
  ['snake', 'latestPDF', 'latest_pdf'],
  ['snake', 'userURL', 'user_url'],
  ['snake', 'ownerAPIKey', 'owner_api_key'],
  ['snake', 'address2Line', 'address2_line'],
  ['kebab', 'BlogPostTitle', 'blog-post-title'],
  ['title', 'hello big world', 'Hello Big World'],
  ['slug', ' Héllo, World! 2026 ', 'hello-world-2026'],
  ['plural', 'post', 'posts'],
  ['plural', 'category', 'categories'],
  ['plural', 'person', 'people'],
  ['singular', 'categories', 'category'],
  ['ucfirst', 'oriel', 'Oriel'],
  ['lcfirst', 'Oriel', 'oriel'],
] as const)('Str.%s(%j) = %j', (method, input, expected) => {
  expect((Str[method] as (v: string) => string)(input)).toBe(expected)
})

test('plural respects count', () => {
  expect(Str.plural('post', 1)).toBe('post')
  expect(Str.plural('post', 2)).toBe('posts')
})

test('snake with a custom delimiter', () => {
  expect(Str.snake('BlogPost', '.')).toBe('blog.post')
})

test('is() matches * wildcards and exact strings', () => {
  expect(Str.is('admin/*', 'admin/users/1')).toBe(true)
  expect(Str.is('admin.*', 'admin.dashboard')).toBe(true)
  expect(Str.is('posts.index', 'posts.index')).toBe(true)
  expect(Str.is('posts.*', 'users.index')).toBe(false)
  expect(Str.is('a.b', 'aXb')).toBe(false) // dots are literal
})

test('substring helpers', () => {
  expect(Str.after('app/Models/Post', '/')).toBe('Models/Post')
  expect(Str.afterLast('app/Models/Post', '/')).toBe('Post')
  expect(Str.before('app/Models/Post', '/')).toBe('app')
  expect(Str.beforeLast('app/Models/Post', '/')).toBe('app/Models')
  expect(Str.between('[a]', '[', ']')).toBe('a')
  expect(Str.after('abc', 'x')).toBe('abc')
  expect(Str.startsWith('oriel', ['x', 'or'])).toBe(true)
  expect(Str.endsWith('oriel', 'el')).toBe(true)
  expect(Str.contains('oriel', ['ie'])).toBe(true)
  expect(Str.limit('The quick brown fox', 9)).toBe('The quick...')
  expect(Str.limit('short', 10)).toBe('short')
  expect(Str.start('path', '/')).toBe('/path')
  expect(Str.start('/path', '/')).toBe('/path')
  expect(Str.finish('path', '/')).toBe('path/')
})

test('random and uuid', () => {
  expect(Str.random(32)).toMatch(/^[A-Za-z0-9]{32}$/)
  expect(Str.random()).toHaveLength(16)
  expect(Str.uuid()).toMatch(/^[0-9a-f-]{36}$/)
})

test('limit counts characters, so an emoji is never cut in half', () => {
  expect(Str.limit('Nice 😀 day', 6)).toBe('Nice 😀...')
  expect(Str.limit('Nice 😀', 6)).toBe('Nice 😀')
})

test('is() gives the same answers with its patterns kept, and after more patterns than it keeps', () => {
  const cases: Array<[string, string, boolean]> = [
    ['api/*', 'api/users', true],
    ['api/*', 'web/users', false],
    ['a.b', 'axb', false],
    ['*', 'anything/at/all', true],
    ['line*', 'line\nbreak', true],
  ]
  for (let round = 0; round < 2; round++) for (const [pattern, value, expected] of cases) expect(Str.is(pattern, value)).toBe(expected)
  for (let i = 0; i < 1000; i++) expect(Str.is(`p${i}/*`, `p${i}/x`)).toBe(true)
  for (const [pattern, value, expected] of cases) expect(Str.is(pattern, value)).toBe(expected)
})
