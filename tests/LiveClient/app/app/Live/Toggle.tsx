import { Component } from '@orieljs/live'

/** An Alpine component inside a Live component. */
export default class Toggle extends Component {
  count = 0

  increment(): void {
    this.count++
  }

  render() {
    return (
      <div>
        <span id="count">{this.count}</span>
        <button id="inc" o:click="increment">+</button>
        <div id="alpine" x-data="{ open: false }">
          <button id="open" x-on:click="open = true">open</button>
          <p id="panel" x-show="open">
            Panel
          </p>
        </div>
      </div>
    )
  }
}
