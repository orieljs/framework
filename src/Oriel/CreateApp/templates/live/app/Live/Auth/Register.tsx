import { Auth, Component, event, Hash, Registered, route, Rule } from '@orieljs/framework'
import { User } from '../../Models/User'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'
import TextLink from '../../../resources/views/components/text-link'

export default class Register extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Register'

  name = ''
  email = ''
  password = ''
  password_confirmation = ''

  /** Handle an incoming registration request. */
  async register(): Promise<void> {
    const validated = await this.validate<{ name: string; email: string; password: string }>({
      name: ['required', 'string', 'max:255'],
      email: ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users'],
      password: ['required', 'string', 'confirmed', Rule.password()],
    })

    const user = await User.create({
      name: validated.name,
      email: validated.email,
      password: await Hash.make(validated.password),
    })

    await event(new Registered(user))

    await Auth.login(user)

    this.redirect(route('dashboard', undefined, false), { navigate: true })
  }

  render() {
    return (
      <AuthPage title="Create an account" description="Enter your details below to create your account">
        <form class="grid gap-5" o:submit="register">
          <Field id="name" label="Name" type="text" autocomplete="name" placeholder="Full name" required autofocus error={this.errors.first('name')} />

          <Field id="email" label="Email address" type="email" autocomplete="email" placeholder="email@example.com" required error={this.errors.first('email')} />

          <Field id="password" label="Password" type="password" autocomplete="new-password" placeholder="Password" required error={this.errors.first('password')} />

          <Field
            id="password_confirmation"
            label="Confirm password"
            type="password"
            autocomplete="new-password"
            placeholder="Confirm password"
            required
            error={this.errors.first('password_confirmation')}
          />

          <button type="submit" class="btn w-full">
            Create account
          </button>

          <p class="text-center text-sm text-muted">
            Already registered? <TextLink href={route('login', undefined, false)}>Log in</TextLink>
          </p>
        </form>
      </AuthPage>
    )
  }
}
