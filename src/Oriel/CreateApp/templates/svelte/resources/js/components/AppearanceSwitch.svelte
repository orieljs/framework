<script lang="ts">
  import Icon, { type IconName } from '@/components/Icon.svelte'
  import { useAppearance } from '@/lib/appearance.svelte'
  import type { Appearance } from '@/appearance'

  // The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
  // The current choice is the pressed button.
  let { icons = false }: { icons?: boolean } = $props()

  const choices: { value: Appearance; label: string; icon: IconName }[] = [
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'dark', label: 'Dark', icon: 'moon' },
    { value: 'system', label: 'System', icon: 'monitor' },
  ]

  const appearance = useAppearance()
</script>

<div class={icons ? 'seg seg-icons' : 'seg'} role="group" aria-label={icons ? 'Theme' : 'Appearance'}>
  {#each choices as { value, label, icon } (value)}
    <button
      type="button"
      aria-pressed={appearance.current === value}
      aria-label={icons ? `${label} theme` : undefined}
      title={icons ? label : undefined}
      onclick={() => appearance.set(value)}
    >
      {#if icons}<Icon name={icon} />{:else}{label}{/if}
    </button>
  {/each}
</div>
