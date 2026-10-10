import { applyReplacements, DEFAULT_MESSAGES, defaultAttributeName } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

describe('defaultAttributeName', () => {
  test('snake_cases and spaces out an attribute name', () => {
    expect(defaultAttributeName('first_name')).toBe('first name')
    expect(defaultAttributeName('firstName')).toBe('first name')
  })

  test('humanizes each dotted segment, keeping the dots', () => {
    expect(defaultAttributeName('items.0.product_name')).toBe('items.0.product name')
  })
})

describe('applyReplacements', () => {
  test('substitutes :attribute and every other :placeholder', () => {
    const result = applyReplacements('The :attribute field must not be greater than :max.', {
      attribute: 'name',
      max: '255',
    })
    expect(result).toBe('The name field must not be greater than 255.')
  })

  test('a placeholder with no matching replacement is left as-is', () => {
    expect(applyReplacements('The :attribute field is required.', {})).toBe('The :attribute field is required.')
  })
})

describe('DEFAULT_MESSAGES (Laravel English validation.php)', () => {
  test('covers the base rule names used by the registry', () => {
    for (const key of [
      'required',
      'string',
      'email',
      'max.string',
      'max.numeric',
      'max.array',
      'max.file',
      'min.string',
      'between.string',
      'size.string',
      'unique',
      'exists',
      'confirmed',
      'in',
      'not_in',
      'regex',
      'date',
      'before',
      'after',
      'array',
      'integer',
      'numeric',
      'boolean',
      'file',
      'image',
      'mimes',
      'url',
      'uuid',
      'alpha',
      'alpha_num',
      'alpha_dash',
      'same',
      'different',
      'accepted',
      'digits',
      'required_if',
      'required_with',
    ]) {
      expect(DEFAULT_MESSAGES[key], `missing message for "${key}"`).toBeTypeOf('string')
    }
  })

  test("the file rules' lines are Laravel 12's", () => {
    expect(DEFAULT_MESSAGES.image).toBe('The :attribute field must be an image.')
    expect(DEFAULT_MESSAGES.mimes).toBe('The :attribute field must be a file of type: :values.')
    expect(DEFAULT_MESSAGES.mimetypes).toBe('The :attribute field must be a file of type: :values.')
    expect(DEFAULT_MESSAGES.extensions).toBe('The :attribute field must have one of the following extensions: :values.')
    expect(DEFAULT_MESSAGES.dimensions).toBe('The :attribute field has invalid image dimensions.')
  })

  test('every message contains :attribute (except current_password, as in Laravel)', () => {
    expect(DEFAULT_MESSAGES.current_password).toBe('The password is incorrect.')
    for (const [key, message] of Object.entries(DEFAULT_MESSAGES)) {
      if (key === 'current_password') continue
      expect(message, `"${key}" should mention :attribute`).toMatch(/:attribute/)
    }
  })
})
