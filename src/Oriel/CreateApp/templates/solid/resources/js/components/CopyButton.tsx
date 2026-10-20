import { createSignal, onCleanup } from 'solid-js'

/**
 * A command with a Copy button: it copies the command and says "Copied" for two seconds, also in the polite live
 * region after the button, so screen readers announce it. Where the browser offers no clipboard (plain http) or
 * refuses the write, it stays on "Copy".
 */
export default function CopyButton(props: { command: string }) {
  const [copied, setCopied] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(timer))

  const copy = () =>
    void navigator.clipboard?.writeText(props.command).then(
      () => {
        setCopied(true)
        clearTimeout(timer)
        timer = setTimeout(() => setCopied(false), 2000)
      },
      () => {},
    )

  return (
    <>
      <button type="button" class="copy" onClick={copy}>
        <code>{props.command}</code>
        <span class="copy-label">{copied() ? 'Copied' : 'Copy'}</span>
      </button>
      <span class="sr-only" aria-live="polite">
        {copied() ? 'Copied' : ''}
      </span>
    </>
  )
}
