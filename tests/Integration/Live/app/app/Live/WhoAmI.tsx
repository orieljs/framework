import { Component, request } from '@orieljs/framework'
import type { FixtureUser } from '../Support/user'

/** A Live page in the Inertia app: who is signed in, a counter, and links to the Inertia page. */
export default class WhoAmI extends Component {
  static override layout = 'components.layouts.browser'
  static override title = 'Who am I'

  count = 0

  increment(): void {
    this.count++
  }

  async render() {
    const user = await request().user<FixtureUser>()

    return (
      <main>
        <p id="who">{user?.name ?? 'Guest'}</p>
        <button id="increment" type="button" o:click="increment">
          {this.count}
        </button>
        <a id="to-home" href="/home" o:navigate>
          Home
        </a>
      </main>
    )
  }
}
