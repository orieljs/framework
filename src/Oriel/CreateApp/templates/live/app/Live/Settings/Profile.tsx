import { Component, Live, request, route, Rule } from '@orieljs/framework'
import type { User } from '../../Models/User'
import { throttle } from '../../Support/throttle'
import Field from '../../../resources/views/components/field'
import SettingsLayout from '../../../resources/views/components/settings/layout'
import Status from '../../../resources/views/components/status'
import DeleteUserForm from './DeleteUserForm'

export default class Profile extends Component {
  static override title = 'Profile settings'

  name = ''
  email = ''
  /** "Saved" after a save, until the next request (not state: a private field). */
  #saved = false

  /** Mount the component. */
  async mount(): Promise<void> {
    const user = (await request().user<User>())!

    this.name = user.name
    this.email = user.email
  }

  /** Update the profile information for the currently authenticated user. */
  async updateProfileInformation(): Promise<void> {
    const user = (await request().user<User>())!

    const validated = await this.validate({
      name: ['required', 'string', 'max:255'],

      email: ['required', 'string', 'lowercase', 'email', 'max:255', Rule.unique('users').ignore(user.id)],
    })

    user.fill(validated)

    if (user.isDirty('email')) {
      user.email_verified_at = null
    }

    await user.save()

    this.#saved = true
    this.dispatch('profile-updated', { name: user.name, email: user.email })
  }

  /** Send an email verification notification to the current user. */
  async resendVerificationNotification(): Promise<void> {
    const user = (await request().user<User>())!

    // Six links a minute, counted with the Verify email page's.
    await throttle(`verification-notification|${user.id}`, 'email')

    if (user.hasVerifiedEmail()) {
      this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)), { navigate: true })

      return
    }

    await user.sendEmailVerificationNotification()

    request().session().flash('status', 'verification-link-sent')
  }

  async render() {
    const user = (await request().user<User>())!

    return (
      <SettingsLayout current="profile.edit">
        <section class="card section">
          <div class="grid content-start gap-1">
            <h2 class="section-title">Profile information</h2>
            <p class="description">Update your name and email address</p>
          </div>

          <form class="form" o:submit="updateProfileInformation">
            <Field id="name" label="Name" type="text" autocomplete="name" placeholder="Full name" required error={this.errors.first('name')} />

            <Field id="email" label="Email address" type="email" autocomplete="username" placeholder="Email address" required error={this.errors.first('email')} />

            {/* Always rendered, so the actions row below keeps its node and "Saved" lands in the same element when the email changes. */}
            <div class="contents">
              {user.hasVerifiedEmail() ? null : (
                <>
                  <p class="text-sm text-body">
                    Your email address is unverified.{' '}
                    <button type="button" class="link" o:click-prevent="resendVerificationNotification">
                      Click here to re-send the verification email.
                    </button>
                  </p>

                  <Status message={request().session().get('status') === 'verification-link-sent' ? 'A new verification link has been sent to your email address.' : undefined} />
                </>
              )}
            </div>

            <div class="flex items-center gap-4">
              <button type="submit" class="btn">
                Save
              </button>
              <Status message={this.#saved ? 'Saved' : undefined} />
            </div>
          </form>
        </section>

        <Live component={DeleteUserForm} />
      </SettingsLayout>
    )
  }
}
