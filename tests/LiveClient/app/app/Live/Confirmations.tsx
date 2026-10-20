import { Component } from '@orieljs/live'

/** o:confirm on buttons, a nested action, a key, a -once, a -window shortcut and a form. `log` is what ran, in order. */
export default class Confirmations extends Component {
  log: string[] = []

  remove(what: string): void {
    this.log.push(what)
  }

  render() {
    return (
      <div>
        <p id="log">{this.log.join(',')}</p>
        <button id="tag" type="button" o:click="remove('tag')" o:confirm="Delete this tag?">
          Delete tag
        </button>
        <button id="default" type="button" o:click="remove('default')" o:confirm>
          Delete
        </button>
        <button id="lines" type="button" o:click="remove('lines')" o:confirm={'Delete the post?\\nIts comments go too.'}>
          Delete post
        </button>
        <button id="typed" type="button" o:click="remove('typed')" o:confirm-prompt="Type DELETE to confirm|DELETE">
          Delete account
        </button>
        <button id="unexpected" type="button" o:click="remove('unexpected')" o:confirm-prompt="Type DELETE to confirm">
          No expectation
        </button>
        <div id="row" o:click="remove('row')">
          <button id="inner" type="button" o:click="remove('inner')" o:confirm="Remove the row?">
            Remove
          </button>
        </div>
        <input id="key" aria-label="Key" o:keydown-enter="remove('key')" o:confirm="Press enter?" />
        <button id="once" type="button" o:click-once="remove('once')" o:confirm="Only once?">
          Once
        </button>
        <button id="typed-once" type="button" o:click-once="remove('typed-once')" o:confirm-prompt="Type DELETE to confirm|DELETE">
          Delete once
        </button>
        <aside id="escape" o:keydown-escape-window="remove('escape')" o:confirm="Close everything?" />
        <form id="form" o:submit="remove('form')" o:confirm="Send it?">
          <button id="send" type="submit">
            Send
          </button>
        </form>
      </div>
    )
  }
}
