import { AuthorizationErrorImpl, UnknownValidationRuleError, ValidationErrorImpl } from '@orieljs/validation'
import { expect, test } from 'vitest'

test('ValidationErrorImpl is a 422 OrielError carrying the errors and errorBag', () => {
  const error = new ValidationErrorImpl({ email: ['The email field is required.'] }, 'default')
  expect(error.kind).toBe('Validation')
  expect(error.status).toBe(422)
  expect(error.errors).toEqual({ email: ['The email field is required.'] })
  expect(error.errorBag).toBe('default')
  expect(error).toBeInstanceOf(Error)
  expect(error.name).toBe('ValidationError')
})

test('ValidationErrorImpl defaults errorBag to "default"', () => {
  expect(new ValidationErrorImpl({}).errorBag).toBe('default')
})

test('AuthorizationErrorImpl is a 403 OrielError with a sensible default message', () => {
  const error = new AuthorizationErrorImpl()
  expect(error.kind).toBe('Authorization')
  expect(error.status).toBe(403)
  expect(error.message).toBe('This action is unauthorized.')
  expect(error.name).toBe('AuthorizationError')
})

test('UnknownValidationRuleError names the rule (a developer error, not a user-facing one)', () => {
  const error = new UnknownValidationRuleError('uppercase')
  expect(error.kind).toBe('Server')
  expect(error.status).toBe(500)
  expect(error.message).toMatch(/uppercase/)
})
