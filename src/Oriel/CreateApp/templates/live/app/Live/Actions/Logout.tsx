import { Auth, Component, request } from '@orieljs/framework'
import Icon from '../../../resources/views/components/icon'

/** The user menu's Log out button: logs the current user out of the application. */
export default class Logout extends Component {
  /** Logs the user out, invalidates the session and renews the CSRF token (the verify page and account deletion too). */
  static async run(): Promise<void> {
    await Auth.logout()

    await request().session().invalidate()
    request().session().regenerateToken()
  }

  /** Log the current user out of the application. */
  async logout(): Promise<void> {
    await Logout.run()

    // A full page load, not o:navigate: the page at / need not be a Live page.
    this.redirect('/')
  }

  render() {
    return (
      <button type="button" class="menu-item" o:click="logout">
        <Icon name="logout" />
        Log out
      </button>
    )
  }
}
