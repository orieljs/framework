import { request, session } from '@orieljs/framework'
import { Component } from '@orieljs/live'

/** Flashes a status from its actions and shows the session's status (the kits' forgot-password page does this). */
export class Notice extends Component {
  save() {
    request().session().flash('status', 'Saved.')
  }

  saveAndLeave() {
    session().flash('status', 'Saved.')
    this.redirect('/notice')
  }

  render() {
    return <p id="status">{request().session().get<string | undefined>('status') ?? 'none'}</p>
  }
}

/** Only redirects: in the same request as a Notice, its flash is for the next page. */
export class Leave extends Component {
  go() {
    this.redirect('/notice')
  }

  render() {
    return <p>leave</p>
  }
}
