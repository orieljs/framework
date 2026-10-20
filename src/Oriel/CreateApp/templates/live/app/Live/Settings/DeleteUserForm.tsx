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

    const user = (await request().user<User>())!

    await Logout.run()

    await user.delete()

    this.redirect('/')
  }

  render() {
    return (
      <section class="card card-danger section">
        <div class="grid content-start gap-1">
          <h2 class="section-title">Delete account</h2>
          <p class="description">Delete your account and all of its resources</p>
        </div>

        <form class="form" o:submit="deleteUser" o:confirm="Are you sure you want to delete your account?">
          <p class="text-sm text-body">Please proceed with caution, this cannot be undone.</p>

          <Field id="password" label="Password" type="password" autocomplete="current-password" placeholder="Password" error={this.errors.first('password')} />

          <div>
            <button type="submit" class="btn btn-danger">
              Delete account
            </button>
          </div>
        </form>
      </section>
    )
  }
}
