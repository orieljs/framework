import { Component, On } from '@orieljs/live'

export default class Receiver extends Component {
  received: string[] = []

  @On('pinged')
  pinged({ by }: { by?: string }): void {
    this.received.push(String(by))
  }

  render() {
    return <p class="received">{this.received.join(',')}</p>
  }
}
