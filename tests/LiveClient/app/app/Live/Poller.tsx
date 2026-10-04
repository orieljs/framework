import { Component } from '@orieljs/live'

export default class Poller extends Component {
  ticks = 0

  tick(): void {
    this.ticks++
  }

  render() {
    return (
      <div o:poll-100ms="tick">
        <span id="ticks">{this.ticks}</span>
      </div>
    )
  }
}
