import { directiveOf } from './utils'

/** What an element's o:confirm decides for one of its actions: run it, refuse it (the event stops), or skip it. */
export type Confirmation = 'run' | 'refuse' | 'skip'

/**
 * o:confirm (Livewire's wire:confirm), asked when one of the element's o:<event> actions is about to run.
 * `o:confirm="Delete this tag?"` asks with the browser's confirm dialog; an empty value asks "Are you sure?" and `\n`
 * in the message is a line break. `o:confirm-prompt="Type DELETE to confirm|DELETE"` (`o:confirm.prompt` in HTML) asks
 * with a prompt and runs only when the answer is exactly the text after the `|`; without one, it warns and runs nothing.
 */
export function confirmAction(el: Element): Confirmation {
  const directive = directiveOf(el, 'confirm')
  if (directive === undefined) return 'run'
  let message = directive.value.replaceAll('\\n', '\n')
  if (message === '') message = 'Are you sure?'
  if (!directive.modifiers.includes('prompt')) return window.confirm(message) ? 'run' : 'refuse'
  const [question, expected] = message.split('|')
  if (!expected) {
    console.warn('Live: Must provide expectation with o:confirm.prompt')
    return 'skip'
  }
  return window.prompt(question) === expected ? 'run' : 'refuse'
}
