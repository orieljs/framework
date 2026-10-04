import { Component } from '@orieljs/live'

/** Directives with the once, window and document modifiers. */
export default class Shortcuts extends Component {
  log: string[] = []

  record(source: string): void {
    this.log.push(source)
  }

  render() {
    return (
      <div>
        <section id="modal" o:keydown-escape-window="record('window')">
          <input id="inside" />
          <input id="search" o:keydown-escape-stop="record('search')" />
        </section>
        <aside o:keydown-escape-document="record('document')" />
        <button id="once" o:click-once="record('once')">once</button>
        <p id="log">{this.log.join(',')}</p>
      </div>
    )
  }
}
