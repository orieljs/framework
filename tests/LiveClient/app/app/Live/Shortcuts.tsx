import { Component } from '@orieljs/live'

/** Directives with the once, window and document modifiers, and on events that don't bubble. */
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
        <form id="once-form" o:submit-once="record('submit')">
          <input name="q" />
        </form>
        <div id="self-wrapper" o:submit-self="record('wrapper')">
          <form id="plain-form" action="/search">
            <input name="q" />
          </form>
        </div>
        <video id="video" o:play="record('play')" o:resize="record('resize')" />
        <details id="details" o:toggle="record('toggle')">
          <summary>More</summary>
        </details>
        <dialog id="dialog" o:close="record('close')" />
        <p id="log">{this.log.join(',')}</p>
      </div>
    )
  }
}
