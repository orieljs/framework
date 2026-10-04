import { Component } from '@orieljs/live'

export default class Counter extends Component {
  count = 0

  increment(by = 1): number {
    this.count += by
    return this.count
  }

  render() {
    return (
      <div>
        <span>{this.count}</span>
        <button o:click="increment">+</button>
      </div>
    )
  }
}
