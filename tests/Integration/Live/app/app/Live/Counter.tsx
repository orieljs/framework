import { Component } from '@orieljs/framework'

/** A full-page component: Route.get('/counter', Counter). */
export default class Counter extends Component {
  static override title = 'Counter'
  count = 0

  increment(): void {
    this.count++
  }

  render() {
    return (
      <main>
        <h1 id="heading">Counter</h1>
        <span id="count">{this.count}</span>
        <button id="increment" o:click="increment">+</button>
        <a id="to-dashboard" href="/dashboard" o:navigate>
          Dashboard
        </a>
      </main>
    )
  }
}
