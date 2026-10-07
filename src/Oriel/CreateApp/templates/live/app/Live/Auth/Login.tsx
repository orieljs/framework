import { __, Auth, Component, event, Lockout, RateLimiter, request, Route, route, ValidationException } from '@orieljs/framework'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'
import Status from '../../../resources/views/components/status'
import TextLink from '../../../resources/views/components/text-link'

export default class Login extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Log in'

  email = ''
  password = ''
  remember = false

  /** Handle an incoming authentication request. */
  async login(): Promise<void> {
    await this.validate({
      email: ['required', 'string', 'email'],
      password: ['required', 'string'],
    })

    await this.#ensureIsNotRateLimited()

    if (!(await Auth.attempt({ email: this.email, password: this.password }, this.remember))) {
      await RateLimiter.hit(this.#throttleKey())

      throw ValidationException.withMessages({
        email: __('auth.failed'),
      })
    }

    await RateLimiter.clear(this.#throttleKey())
    await request().session().regenerate()

    // The page the guest asked for (stored as a path), else the dashboard.
    this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)), { navigate: true })
  }

  /** Ensure the authentication request is not rate limited. */
  async #ensureIsNotRateLimited(): Promise<void> {
    if (!(await RateLimiter.tooManyAttempts(this.#throttleKey(), 5))) {
      return
    }

    await event(new Lockout(request()))

    const seconds = await RateLimiter.availableIn(this.#throttleKey())

    throw ValidationException.withMessages({
      email: __('auth.throttle', {
        seconds,
        minutes: Math.ceil(seconds / 60),
      }),
    })
  }

  /** Get the authentication rate limiting throttle key. */
  #throttleKey(): string {
    return `${this.email.toLowerCase()}|${request().ip() ?? ''}`
  }

  render() {
    return (
      <AuthPage title="Log in to your account" description="Enter your email and password below to log in">
        <Status message={request().session().get<string | undefined>('status')} />

        <form class="card grid gap-5" o:submit="login">
          <Field id="email" label="Email address" type="email" autocomplete="email" placeholder="email@example.com" required autofocus error={this.errors.first('email')} />

          <Field
            id="password"
            label="Password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            required
            error={this.errors.first('password')}
            aside={
              Route.has('password.request') ? (
                <TextLink href={route('password.request', undefined, false)} class="ml-auto">
                  Forgot password?
                </TextLink>
              ) : undefined
            }
          />

          <div class="flex items-center gap-3">
            <input id="remember" name="remember" type="checkbox" class="accent-glow-violet" o:model="remember" />
            <label class="label" for="remember">
              Remember me
            </label>
          </div>

          <button type="submit" class="btn w-full">
            Log in
          </button>

          <p class="text-center text-dim">
            Don't have an account? <TextLink href={route('register', undefined, false)}>Sign up</TextLink>
          </p>
        </form>
      </AuthPage>
    )
  }
}
