import { Component } from '@orieljs/live'

/** A page-wide o:submit-…-once beside a plain form. */
export default class PageWideSubmit extends Component {
  log: string[] = []

  record(source: string): void {
    this.log.push(source)
  }

  render() {
    return (
      <div>
        <aside o:submit-window-once="record('window')" />
        <form id="elsewhere" action="/search">
          <input name="q" />
        </form>
        <p id="log">{this.log.join(',')}</p>
      </div>
    )
  }
}
