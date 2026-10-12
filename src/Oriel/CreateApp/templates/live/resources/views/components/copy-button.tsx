/** A command with a Copy button: resources/js/app.ts copies `data-copy` and says "Copied" for two seconds. */
export default function CopyButton({ command }: { command: string }) {
  return (
    <button type="button" class="copy" data-copy={command}>
      <code>{command}</code>
      <span class="copy-label">Copy</span>
    </button>
  )
}
