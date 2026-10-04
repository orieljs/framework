import { Component } from '@orieljs/live'

export default class Sender extends Component {
  ping(): void {
    this.dispatch('pinged', { by: 'sender' })
  }

  pingFirst(): void {
    this.dispatch('pinged', { by: 'to' }).to('receiver')
  }

  render() {
    return (
      <div>
        <button id="ping" o:click="ping">ping</button>
      </div>
    )
  }
}
