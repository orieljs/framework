import { suggest } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

describe('suggest', () => {
  const names = ['migrate', 'migrate:rollback', 'migrate:fresh', 'make:model', 'make:controller', 'route:list']

  test('a close typo suggests the intended command first', () => {
    expect(suggest('migrat', names)[0]).toBe('migrate')
  })

  test('a prefix match is included even beyond the edit-distance cutoff', () => {
    expect(suggest('migrate:', names)).toContain('migrate:rollback')
  })

  test('nothing close returns an empty list', () => {
    expect(suggest('zzz-completely-unrelated', names)).toEqual([])
  })

  test('respects the limit', () => {
    expect(suggest('migrate', names, 1)).toHaveLength(1)
  })
})
