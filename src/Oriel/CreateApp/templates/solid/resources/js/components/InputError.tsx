import { Show } from 'solid-js'

/** A field's validation message, rendered only when there is one. */
export default function InputError(props: { message?: string }) {
  return (
    <Show when={props.message}>
      <p class="error">{props.message}</p>
    </Show>
  )
}
