/**
 * A command with a Copy button and, after it, the polite live region that announces "Copied". The page's script
 * copies `data-copy` on a click and shows "Copied" in both for two seconds.
 */
export default function CopyButton({ command }: { command: string }) {
  return (
    <>
      <button type="button" class="copy" data-copy={command}>
        <code>{command}</code>
        <span class="copy-label">Copy</span>
      </button>
      <span class="sr-only" aria-live="polite"></span>
    </>
  )
}
