import { Component } from '@orieljs/live'

/** A form carrying its own page-wide o:submit-…-once. */
export default class OwnFormOnce extends Component {
  log: string[] = []

  record(source: string): void {
    this.log.push(source)
  }

  render() {
    return (
      <div>
        <form id="own" o:submit-document-once="record('own')">
          <input name="q" />
        </form>
        <p id="log">{this.log.join(',')}</p>
      </div>
    )
  }
}
