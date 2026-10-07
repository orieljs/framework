import { Component, request } from '@orieljs/framework'
import type { User } from '../../Models/User'
import Field from '../../../resources/views/components/field'
import Logout from '../Actions/Logout'

/** The profile page's last section: deleting the account, confirmed with the current password. */
export default class DeleteUserForm extends Component {
  password = ''

  /** Delete the currently authenticated user. */
  async deleteUser(): Promise<void> {
    await this.validate({
      password: ['required', 'string', 'current_password'],
    })

    const user = request().user<User>()!

    await Logout.run()

    await user.delete()

    this.redirect('/')
  }

  render() {
    return (
      <section class="card grid gap-5">
        <div class="grid gap-2">
          <h2 class="text-subheading font-semibold">Delete account</h2>
          <p class="text-dim">Delete your account and all of its resources</p>
        </div>

        <form class="grid gap-5" o:submit="deleteUser">
          <p class="text-ash">Please proceed with caution, this cannot be undone.</p>

          <Field id="password" label="Password" type="password" autocomplete="current-password" placeholder="Password" error={this.errors.first('password')} />

          <button type="submit" class="btn btn-danger">
            Delete account
          </button>
        </form>
      </section>
    )
  }
}
