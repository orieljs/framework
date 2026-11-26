import { __, event, FormRequest, Lockout, RateLimiter, request, TwoFactor, ValidationException } from '@orieljs/framework'

export class LoginRequest extends FormRequest {
  /** Determine if the user is authorized to make this request. */
  override authorize(): boolean {
    return true
  }

  /** Get the validation rules that apply to the request. */
  rules() {
    return {
      email: ['required', 'string', 'email'],
      password: ['required', 'string'],
    } as const
  }

  /**
   * Attempt to authenticate the request's credentials: 'authenticated' when the user is signed in, 'challenge' when
   * their authenticator app is asked for a code first.
   */
  async authenticate(): Promise<'authenticated' | 'challenge'> {
    await this.ensureIsNotRateLimited()

    const result = await TwoFactor.attempt(request().only('email', 'password'), request().boolean('remember'))

    if (result === false) {
      await RateLimiter.hit(this.throttleKey())

      throw ValidationException.withMessages({
        email: __('auth.failed'),
      })
    }

    await RateLimiter.clear(this.throttleKey())

    if (result === 'challenge') {
      // The challenge's limiter (routes/auth.ts) counts codes for this account, wherever they come from.
      request().session().put('login.email', String(request().input('email')).toLowerCase())
    }

    return result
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
