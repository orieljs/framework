import { __, Auth, event, FormRequest, Lockout, RateLimiter, request, ValidationException } from '@orieljs/framework'
import type { Rules } from '@orieljs/framework/contracts'

export class LoginRequest extends FormRequest {
  /** Determine if the user is authorized to make this request. */
  override authorize(): boolean {
    return true
  }

  /** Get the validation rules that apply to the request. */
  rules(): Rules {
    return {
      email: ['required', 'string', 'email'],
      password: ['required', 'string'],
    }
  }

  /** Attempt to authenticate the request's credentials. */
  async authenticate(): Promise<void> {
    await this.ensureIsNotRateLimited()

    if (!(await Auth.attempt(request().only('email', 'password'), request().boolean('remember')))) {
      await RateLimiter.hit(this.throttleKey())

      throw ValidationException.withMessages({
        email: __('auth.failed'),
      })
    }

    await RateLimiter.clear(this.throttleKey())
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
