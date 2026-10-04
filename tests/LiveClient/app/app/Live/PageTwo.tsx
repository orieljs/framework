import { Component } from '@orieljs/live'

export default class PageTwo extends Component {
  static override title = 'Two'
  visits = 0

  visit(): void {
    this.visits++
  }

  render() {
    return (
      <main>
        <h1 id="heading">Page two</h1>
        <span id="visits">{this.visits}</span>
        <button id="visit" o:click="visit">visit</button>
        <a id="to-one" href="/one" o:navigate>
          One
        </a>
      </main>
    )
  }
}
