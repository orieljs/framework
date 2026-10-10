import { Show } from 'solid-js'

/** A field's validation message, rendered only when there is one. Its id is what the input's aria-describedby names. */
export default function InputError(props: { id?: string; message?: string }) {
  return (
    <Show when={props.message}>
      <p class="error" id={props.id}>
        {props.message}
      </p>
    </Show>
  )
}
