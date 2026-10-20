/**
 * The `o:` attributes of Live components, typed for TSX: a directive (`o:model`, `o:loading`, …) or an action on a DOM
 * event (`o:click="save"`), with modifiers joined by `-` (`o:model-live`, `o:keydown-enter`). An `o:` name that is
 * neither doesn't compile (`o:clik`, `o:modle`), and the forms listed here are completed by editors and have their
 * values checked. TypeScript doesn't check JSX attribute names that contain a `-` unless the type lists them, so a
 * form that isn't listed (a duration such as `o:model-live-debounce-500ms`, an event's modifiers) is accepted as
 * written, and so is a misspelt one (`o:model-lvie`).
 */

type ModelTrigger = 'live' | 'blur' | 'change' | 'lazy'
type ElementChange = 'remove' | 'class' | 'class-remove' | 'attr'

/**
 * The directives that aren't DOM events, by name: the value each takes (`boolean` for one that can be written bare,
 * `<a o:navigate>`, or from an expression, `o:navigate={external}`: `false` leaves it out) and its modifier forms, the
 * `-`-joined text after the name (`never` for none). A new directive adds a member here, and its name to the Live
 * client's reserved directives.
 */
export interface LiveDirectives {
  /** o:model="title": binds an input to a public property, sent with the next request unless live, blur, change or lazy. */
  model: { value: string; modifiers: ModelTrigger | 'number' | 'debounce' | 'live-debounce' | `${ModelTrigger}-number` }
  /** o:loading: shown (or changed) while the component's request runs. */
  loading: { value: boolean | string; modifiers: ElementChange | 'delay' | `delay-${ElementChange}` }
  /** o:target="save,title": the actions or properties o:loading waits for. */
  target: { value: string; modifiers: never }
  /** o:poll="refresh": calls the method ($refresh without one) every 2.5 s, or every `o:poll-<n>s`. */
  poll: { value: boolean | string; modifiers: 'keep-alive' | 'visible' }
  /** o:navigate on a link: fetches the page and swaps it in; `-hover` prefetches on hover. */
  navigate: { value: boolean; modifiers: 'hover' }
  /** o:offline: shown (or changed) while the browser is offline. */
  offline: { value: boolean | string; modifiers: ElementChange }
  /** o:key: keeps an element's identity across re-renders. */
  key: { value: string | number; modifiers: never }
  /** o:confirm="Delete this tag?": asks before the element's action runs; `-prompt` asks for a typed answer. */
  confirm: { value: boolean | string; modifiers: 'prompt' }
  /** o:announce on a status region: an action that leaves the same message announces it again. */
  announce: { value: boolean; modifiers: never }
}

/**
 * The DOM events `o:<event>` runs an action on. A name with a `-` can't be written in TSX (modifiers are `-`
 * segments), and `offline` is the o:offline directive, not the event. An event this list doesn't have (a custom
 * event a component dispatches) is spread: `<div {...{ 'o:saved': 'refresh' }} />`.
 */
export type LiveEvent =
  | 'click' | 'dblclick' | 'auxclick' | 'contextmenu'
  | 'mousedown' | 'mouseup' | 'mousemove' | 'mouseover' | 'mouseout' | 'mouseenter' | 'mouseleave' | 'wheel'
  | 'pointerdown' | 'pointerup' | 'pointermove' | 'pointerover' | 'pointerout' | 'pointerenter' | 'pointerleave' | 'pointercancel'
  | 'gotpointercapture' | 'lostpointercapture'
  | 'keydown' | 'keyup' | 'keypress'
  | 'input' | 'beforeinput' | 'change' | 'submit' | 'reset' | 'invalid' | 'select' | 'formdata' | 'search'
  | 'focus' | 'blur' | 'focusin' | 'focusout'
  | 'copy' | 'cut' | 'paste'
  | 'drag' | 'dragstart' | 'dragend' | 'dragenter' | 'dragleave' | 'dragover' | 'drop'
  | 'touchstart' | 'touchend' | 'touchmove' | 'touchcancel'
  | 'compositionstart' | 'compositionupdate' | 'compositionend'
  | 'play' | 'pause' | 'playing' | 'ended' | 'timeupdate' | 'volumechange' | 'ratechange' | 'durationchange'
  | 'loadstart' | 'loadeddata' | 'loadedmetadata' | 'canplay' | 'canplaythrough' | 'seeking' | 'seeked'
  | 'waiting' | 'stalled' | 'suspend' | 'emptied' | 'progress' | 'abort' | 'error' | 'load'
  | 'animationstart' | 'animationend' | 'animationiteration' | 'animationcancel'
  | 'transitionstart' | 'transitionend' | 'transitionrun' | 'transitioncancel'
  | 'scroll' | 'scrollend' | 'resize' | 'toggle' | 'beforetoggle' | 'close' | 'cancel'
  | 'online' | 'popstate' | 'hashchange' | 'beforeunload' | 'pagehide' | 'pageshow' | 'storage' | 'message'
  | 'visibilitychange' | 'selectionchange' | 'fullscreenchange' | 'slotchange' | 'cuechange'

/** `o:model`, `o:model-live`, …: each directive and each of its modifier forms, with the directive's value. */
export type LiveDirectiveAttributes = {
  [N in keyof LiveDirectives as `o:${N}` | `o:${N}-${LiveDirectives[N]['modifiers']}`]?: LiveDirectives[N]['value']
}

/** `o:click="save"`: an action (a method, `method(args)`, `$refresh`, `$set(…)`, `$dispatch(…)`) on a DOM event. */
export type LiveEventAttributes = { [E in LiveEvent as `o:${E}`]?: string }

type Letter =
  | 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l' | 'm'
  | 'n' | 'o' | 'p' | 'q' | 'r' | 's' | 't' | 'u' | 'v' | 'w' | 'x' | 'y' | 'z'
type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'

/**
 * Every other attribute, with any value: each name that doesn't start with `o:` (`o`, `href`, `onclick`, `open`,
 * `xlink:href`, `viewBox`; names with a `-`, such as `data-*`, `aria-*` and `hx-post`, are never checked).
 */
export type OtherAttributes = {
  [K in 'o' | `${Exclude<Letter, 'o'> | Uppercase<Letter> | '_' | '$'}${string}` | `o${Letter | Uppercase<Letter> | Digit | '_' | '.' | '$'}${string}`]?: unknown
}
