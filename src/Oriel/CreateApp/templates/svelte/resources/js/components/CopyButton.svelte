<script lang="ts">
  // A command with a Copy button: it copies the command and says "Copied" for two seconds. Where the
  // browser offers no clipboard (plain http) or refuses the write, it stays on "Copy".
  let { command }: { command: string } = $props()

  let copied = $state(false)

  $effect(() => {
    if (!copied) return
    const timer = setTimeout(() => (copied = false), 2000)
    return () => clearTimeout(timer)
  })

  function copy() {
    void navigator.clipboard?.writeText(command).then(
      () => (copied = true),
      () => {},
    )
  }
</script>

<button type="button" class="copy" onclick={copy}><code>{command}</code><span class="copy-label">{copied ? 'Copied' : 'Copy'}</span></button>
