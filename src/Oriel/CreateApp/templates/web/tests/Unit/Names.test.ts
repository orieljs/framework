import { expect, test } from 'vitest'
import { firstName, initials } from '../../resources/js/names'

test('initials: the first and last words, as Laravel’s useInitials', () => {
  expect(initials('Ada Lovelace')).toBe('AL')
  expect(initials('Mira van der Okafor')).toBe('MO')
  expect(initials('ada')).toBe('A')
  expect(initials('  Grace   Hopper ')).toBe('GH')
  expect(initials('')).toBe('')
})

test('the first name greets the user', () => {
  expect(firstName('Ada Lovelace')).toBe('Ada')
  expect(firstName('  Grace Hopper')).toBe('Grace')
  expect(firstName('Mira')).toBe('Mira')
  expect(firstName('')).toBe('')
})
