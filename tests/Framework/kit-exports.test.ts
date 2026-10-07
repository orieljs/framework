import * as framework from '@orieljs/framework'
import * as contracts from '@orieljs/framework/contracts'
import { expect, test } from 'vitest'

test('what the starter kits import is exported: values from the main entry, tokens from /contracts', async () => {
  const auth = await import('@orieljs/auth')
  const cache = await import('@orieljs/cache')
  const routing = await import('@orieljs/routing')
  const validation = await import('@orieljs/validation')
  const support = await import('@orieljs/support')
  expect(framework.Registered).toBe(auth.Registered)
  expect(framework.Verified).toBe(auth.Verified)
  expect(framework.Lockout).toBe(auth.Lockout)
  expect(framework.VerifyEmail).toBe(auth.VerifyEmail)
  expect(framework.EmailVerificationRequest).toBe(auth.EmailVerificationRequest)
  expect(framework.SendEmailVerificationNotification).toBe(auth.SendEmailVerificationNotification)
  // The facade is a proxy: compared by identity, since reading its properties would resolve the limiter.
  expect(Object.is(framework.RateLimiter, cache.RateLimiter)).toBe(true)
  expect(framework.CacheRateLimiter).toBe(cache.CacheRateLimiter)
  expect(framework.ThrottleRequests).toBe(routing.ThrottleRequests)
  expect(framework.ValidateSignature).toBe(routing.ValidateSignature)
  expect(framework.ValidationException).toBe(validation.ValidationException)
  expect(framework.PasswordRule).toBe(validation.PasswordRule)
  expect(framework.__).toBe(support.__)
  expect(framework.__('auth.failed')).toBe('These credentials do not match our records.')
  expect(typeof framework.Rule.password).toBe('function')
  // The RateLimiter name is the facade on the main entry and the token on /contracts.
  expect(contracts.RateLimiter.description).toBe('Cache.RateLimiter')
  expect(Object.is(framework.RateLimiter, contracts.RateLimiter)).toBe(false)
})
