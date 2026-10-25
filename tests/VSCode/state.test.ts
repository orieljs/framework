import { describe, expect, test } from 'vitest'
import { initialState, nextState } from '../../src/Oriel/VSCode/core/state'
import { info } from './fixture'

describe('nextState', () => {
  test('the first success makes the app ready', () => {
    expect(nextState(initialState, { ok: true, info })).toEqual({ info, status: 'ready', error: undefined })
  })

  test('a failure after a success keeps the last good information, stale, with the error', () => {
    const ready = nextState(initialState, { ok: true, info })
    expect(nextState(ready, { ok: false, error: 'SyntaxError in routes/web.ts' })).toEqual({ info, status: 'stale', error: 'SyntaxError in routes/web.ts' })
  })

  test('a failure first has no information', () => {
    expect(nextState(initialState, { ok: false, error: 'Cannot find module' })).toEqual({ info: undefined, status: 'failed', error: 'Cannot find module' })
  })

  test('a success clears the error', () => {
    const stale = nextState(nextState(initialState, { ok: true, info }), { ok: false, error: 'boom' })
    const changed = { ...info, rules: [...info.rules, 'uppercase_first'] }
    expect(nextState(stale, { ok: true, info: changed })).toEqual({ info: changed, status: 'ready', error: undefined })
  })
})
