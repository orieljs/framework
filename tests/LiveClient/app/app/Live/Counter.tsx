import { Component } from '@orieljs/live'

export default class Counter extends Component {
  count = 0
  items = ['a', 'b', 'c']

  increment(by = 1): number {
    this.count += by
    return this.count
  }

  async slow(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 150))
    this.count++
  }

  reverse(): void {
    this.items.reverse()
  }

  render() {
    return (
      <div>
        <span id="count">{this.count}</span>
        <button id="inc" o:click="increment">+</button>
        <button id="inc5" o:click-prevent="increment(5)">+5</button>
        <button id="slow" o:click="slow" o:loading-attr="disabled" o:loading-class="busy">slow</button>
        <span id="busy" o:loading>Saving…</span>
        <span id="idle" o:loading-remove>Idle</span>
        <span id="targeted" o:loading o:target="increment">Counting…</span>
        <span id="delayed" o:loading-delay>Still saving…</span>
        <input id="key" o:keydown-enter="increment(10)" />
        <ul>
          {this.items.map((item) => (
            <li o:key={item}>{item}</li>
          ))}
        </ul>
        <button id="reverse" o:click="reverse">reverse</button>
        <button id="toggle" o:click="$set('count', 100)">set</button>
        <p id="offline" o:offline>You are offline</p>
      </div>
    )
  }
}
