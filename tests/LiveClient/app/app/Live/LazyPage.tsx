import { Component, Live, On } from '@orieljs/live'

/** A slow report, always lazy: its placeholder and its render share the root element. */
export class LazyReport extends Component {
  static override lazy = true
  name = ''
  pings = 0
  bumps = 0

  @On('report-ping')
  ping(): void {
    this.pings++
  }

  bump(): void {
    this.bumps++
  }

  placeholder(params: { name?: string }) {
    return <p id={`report-${params.name ?? ''}`}>Loading…</p>
  }

  render() {
    return <p id={`report-${this.name}`}>Report {this.name} ready</p>
  }
}

/** Three lazy reports: one loads when it scrolls into view, two as soon as the page starts. */
export default class LazyPage extends Component {
  refreshes = 0

  render() {
    return (
      <main>
        <Live component={LazyReport} o:key="a" name="a" />
        <Live component={LazyReport} o:key="b" name="b" lazy="on-load" />
        <Live component={LazyReport} o:key="c" name="c" lazy="on-load" />
        <button id="refresh" type="button" o:click="$set('refreshes', 1)">
          Refresh
        </button>
        <p id="refreshes">{this.refreshes}</p>
      </main>
    )
  }
}
