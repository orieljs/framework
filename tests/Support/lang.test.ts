import { __ } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

describe('__()', () => {
  test("returns Laravel's English auth and password lines", () => {
    expect(__('auth.failed')).toBe('These credentials do not match our records.')
    expect(__('auth.password')).toBe('The provided password is incorrect.')
    expect(__('passwords.reset')).toBe('Your password has been reset.')
    expect(__('passwords.sent')).toBe('We have emailed your password reset link.')
    expect(__('passwords.throttled')).toBe('Please wait before retrying.')
    expect(__('passwords.token')).toBe('This password reset token is invalid.')
    expect(__('passwords.user')).toBe("We can't find a user with that email address.")
  })

  test('fills :placeholders, also as :Placeholder and :PLACEHOLDER', () => {
    expect(__('auth.throttle', { seconds: 42, minutes: 1 })).toBe('Too many login attempts. Please try again in 42 seconds.')
    expect(__('Hello :name, :Name and :NAME', { name: 'ann' })).toBe('Hello ann, Ann and ANN')
  })

  test('longer placeholders are replaced first, so :minutes is not cut by :min', () => {
    expect(__(':minutes min (:min)', { min: 1, minutes: 5 })).toBe('5 min (1)')
  })

  test('an unknown key comes back as is (a sentence used as its own key, like Laravel\'s JSON lines)', () => {
    expect(__('A reset link will be sent if the account exists.')).toBe('A reset link will be sent if the account exists.')
    expect(__('auth.unknown')).toBe('auth.unknown')
  })
})

test("replaces in one pass, so a value that holds a placeholder stays as given (Laravel's strtr)", () => {
  expect(__('Welcome :name, you have :n new messages', { name: ':n', n: 3 })).toBe('Welcome :n, you have 3 new messages')
  expect(__(':a and :b', { a: ':B', b: 'x' })).toBe(':B and x')
})
