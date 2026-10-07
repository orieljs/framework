import { __, event, FormRequest, Hash, Lockout, RateLimiter, request, ValidationException } from '@orieljs/framework'
import type { Rules } from '@orieljs/framework/contracts'
import { User } from '../../../Models/User'

export class LoginRequest extends FormRequest {
  /** Get the validation rules that apply to the request. */
  rules(): Rules {
    return {
      email: ['required', 'string', 'email'],
      password: ['required', 'string'],
    }
  }

  /** Check the request's credentials and return the user (five failures lock the email and IP out for a minute). */
  async authenticate(): Promise<User> {
    await this.ensureIsNotRateLimited()

    const user = await User.query().where('email', String(request().input('email'))).first()

    if (user === undefined || !(await Hash.check(String(request().input('password')), user.password))) {
      await RateLimiter.hit(this.throttleKey())

      throw ValidationException.withMessages({
        email: __('auth.failed'),
      })
    }

    await RateLimiter.clear(this.throttleKey())

    return user
  }

  /** Ensure the login request is not rate limited. */
  async ensureIsNotRateLimited(): Promise<void> {
    if (!(await RateLimiter.tooManyAttempts(this.throttleKey(), 5))) {
      return
    }

    await event(new Lockout(request()))

    const seconds = await RateLimiter.availableIn(this.throttleKey())

    throw ValidationException.withMessages({
      email: __('auth.throttle', {
        seconds,
        minutes: Math.ceil(seconds / 60),
      }),
    })
  }

  /** Get the rate limiting throttle key for the request. */
  throttleKey(): string {
    return `${String(request().input('email', '')).toLowerCase()}|${request().ip() ?? ''}`
  }
}
