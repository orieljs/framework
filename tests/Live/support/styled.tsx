import { Component } from '@orieljs/live'

/** A component with classes, and Live's class attributes, for scrambled builds. */
export class Styled extends Component {
  open = false

  toggle(): void {
    this.open = !this.open
  }

  render() {
    return (
      <div class="flex items-center">
        <button o:click="toggle" o:loading-class="opacity-50">
          {this.open ? 'Close' : 'Open'}
        </button>
        {this.open ? <p class="panel">Hello</p> : null}
      </div>
    )
  }
}
