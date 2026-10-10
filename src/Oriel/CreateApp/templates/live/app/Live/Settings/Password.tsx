import { Component, Hash, request, Rule } from '@orieljs/framework'
import type { User } from '../../Models/User'
import Field from '../../../resources/views/components/field'
import SettingsLayout from '../../../resources/views/components/settings/layout'
import Status from '../../../resources/views/components/status'

export default class Password extends Component {
  static override title = 'Password settings'

  current_password = ''
  password = ''
  password_confirmation = ''
  /** "Saved" after a save, until the next request (not state: a private field). */
  #saved = false

  /** Update the password for the currently authenticated user. */
  async updatePassword(): Promise<void> {
    let validated: { password: string }

    try {
      validated = await this.validate<{ password: string }>({
        current_password: ['required', 'string', 'current_password'],
        password: ['required', 'string', Rule.password(), 'confirmed'],
      })
    } catch (error) {
      this.reset('current_password', 'password', 'password_confirmation')

      throw error
    }

    await request()
      .user<User>()!
      .update({ password: await Hash.make(validated.password) })

    this.reset('current_password', 'password', 'password_confirmation')

    this.#saved = true
    this.dispatch('password-updated')
  }

  render() {
    return (
      <SettingsLayout current="password.edit">
        <section class="card grid gap-5">
          <div class="grid gap-2">
            <h2 class="text-subheading font-semibold">Update password</h2>
            <p class="text-dim">Ensure your account is using a long, random password to stay secure</p>
          </div>

          <form class="grid gap-5" o:submit="updatePassword">
            <Field
              id="current_password"
              label="Current password"
              type="password"
              autocomplete="current-password"
              placeholder="Current password"
              error={this.errors.first('current_password')}
            />

            <Field id="password" label="New password" type="password" autocomplete="new-password" placeholder="New password" error={this.errors.first('password')} />

            <Field
              id="password_confirmation"
              label="Confirm password"
              type="password"
              autocomplete="new-password"
              placeholder="Confirm password"
              error={this.errors.first('password_confirmation')}
            />

            <div class="flex items-center gap-5">
              <button type="submit" class="btn">
                Save password
              </button>
              <Status message={this.#saved ? 'Saved' : undefined} />
            </div>
          </form>
        </section>
      </SettingsLayout>
    )
  }
}
