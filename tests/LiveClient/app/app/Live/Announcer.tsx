import { Component } from '@orieljs/live'

/**
 * Status regions: "Saved" for one response (a private field, as the Live kit's settings pages do), a message kept in
 * state, and a region without o:announce.
 */
export default class Announcer extends Component {
  status = ''
  search = ''
  count = 0
  #saved = false

  save(): void {
    this.#saved = true
  }

  keep(message: string): void {
    this.status = message
  }

  increment(): void {
    this.count++
  }

  render() {
    const saved = this.#saved ? 'Saved' : ''
    return (
      <div>
        <p id="saved" role="status" o:announce>
          {saved}
        </p>
        <p id="kept" role="status" o:announce>
          {this.status}
        </p>
        <p id="plain" role="status">
          {saved}
        </p>
        <input id="search" aria-label="Search" o:model-live="search" />
        <p id="count">{this.count}</p>
        <button id="save" type="button" o:click="save">
          Save
        </button>
        <button id="increment" type="button" o:click="increment">
          More
        </button>
      </div>
    )
  }
}
