import { Component } from '@orieljs/live'

/** Buttons whose actions are written with $action(): the arguments the browser sends are the ones the page wrote. */
export default class TypedActions extends Component {
  calls: unknown[][] = []

  rename(id: number, name: string): void {
    this.calls.push([id, name])
  }

  pin(id: number, options: { tags: string[]; top: boolean } | null): void {
    this.calls.push([id, options])
  }

  increment(by = 1): void {
    this.calls.push([by])
  }

  render() {
    return (
      <div>
        <p id="calls">{JSON.stringify(this.calls)}</p>
        <button id="rename" type="button" o:click={this.$action(this.rename, 5, `It's "Live" </p>`)}>
          Rename
        </button>
        <button id="pin" type="button" o:click={this.$action(this.pin, 7, { tags: ['a'], top: true })}>
          Pin
        </button>
        <button id="increment" type="button" o:click={this.$action(this.increment)}>
          More
        </button>
      </div>
    )
  }
}
