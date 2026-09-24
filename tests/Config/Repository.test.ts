import { Repository } from '@orieljs/config'
import { expect, test } from 'vitest'

const repo = () => new Repository({ app: { name: 'Oriel', providers: ['A'] }, database: { default: 'sqlite' } })

test('get with dot notation and defaults; has', () => {
  expect(repo().get('app.name')).toBe('Oriel')
  expect(repo().get('app.missing', 'x')).toBe('x')
  expect(repo().get('app')).toEqual({ name: 'Oriel', providers: ['A'] })
  expect(repo().has('database.default')).toBe(true)
  expect(repo().has('database.nope')).toBe(false)
})

test('set by key or by object of dot keys', () => {
  const r = repo()
  r.set('app.name', 'Changed')
  r.set({ 'database.default': 'pgsql', 'cache.default': 'memory' })
  expect(r.get('app.name')).toBe('Changed')
  expect(r.get('database.default')).toBe('pgsql')
  expect(r.get('cache.default')).toBe('memory')
})

test('push appends to an array, creating it when missing', () => {
  const r = repo()
  r.push('app.providers', 'B')
  r.push('app.aliases', 'X')
  expect(r.get('app.providers')).toEqual(['A', 'B'])
  expect(r.get('app.aliases')).toEqual(['X'])
})

test('all returns everything', () => {
  expect(Object.keys(repo().all())).toEqual(['app', 'database'])
})
