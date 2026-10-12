<script lang="ts">
  import AppearanceSwitch from '@/components/AppearanceSwitch.svelte'
  import HeadingSmall from '@/components/HeadingSmall.svelte'
  import AppLayout from '@/layouts/AppLayout.svelte'
  import SettingsLayout from '@/layouts/SettingsLayout.svelte'
  import { useAppearance } from '@/lib/appearance.svelte'
  import type { Appearance } from '@/appearance'

  const previews: { value: Appearance; label: string }[] = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'system', label: 'System' },
  ]

  const appearance = useAppearance()
</script>

<AppLayout title="Appearance settings">
  <SettingsLayout>
    <section class="card section">
      <HeadingSmall title="Appearance settings" description="Update your account's appearance settings" />

      <div class="form">
        <AppearanceSwitch />
        <!-- The switch above is the control; the previews repeat it for the mouse. -->
        <div class="previews" aria-hidden="true">
          {#each previews as { value, label } (value)}
            <button
              type="button"
              tabindex="-1"
              class="preview"
              data-current={appearance.current === value ? '' : undefined}
              onclick={() => appearance.set(value)}
            >
              <span class="preview-swatch preview-{value}"></span>{label}
            </button>
          {/each}
        </div>
      </div>
    </section>
  </SettingsLayout>
</AppLayout>
