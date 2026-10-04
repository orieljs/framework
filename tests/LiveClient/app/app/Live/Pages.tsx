import { Component } from '@orieljs/live'

/** Two pages linked with o:navigate. */
export default class Pages extends Component {
  static override title = 'One'
  page = 'one'

  go(): void {
    this.redirect('/two', { navigate: true })
  }

  leave(): void {
    this.redirect('/two')
  }

  render() {
    return (
      <nav>
        <h1 id="heading">Page {this.page}</h1>
        <a id="to-two" href="/two" o:navigate>
          Two
        </a>
        <a id="to-two-hover" href="/two" o:navigate-hover>
          Two (hover)
        </a>
        <button id="go" o:click="go">go</button>
        <button id="leave" o:click="leave">leave</button>
      </nav>
    )
  }
}
