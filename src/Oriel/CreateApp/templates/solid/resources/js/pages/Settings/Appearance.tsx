import { For } from 'solid-js'
import AppearanceSwitch from '@/components/AppearanceSwitch'
import HeadingSmall from '@/components/HeadingSmall'
import AppLayout, { PageTitle } from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'
import { useAppearance } from '@/lib/appearance'
import type { Appearance as Choice } from '@/appearance'

const previews: { value: Choice; label: string; swatchClass: string }[] = [
  { value: 'light', label: 'Light', swatchClass: 'preview-swatch preview-light' },
  { value: 'dark', label: 'Dark', swatchClass: 'preview-swatch preview-dark' },
  { value: 'system', label: 'System', swatchClass: 'preview-swatch preview-system' },
]

export default function Appearance() {
  const [appearance, setAppearance] = useAppearance()

  return (
    <>
      <PageTitle title="Appearance settings" />

      <section class="card section">
        <HeadingSmall title="Appearance settings" description="Update your account's appearance settings" />

        <div class="form">
          <AppearanceSwitch />
          {/* The switch above is the control; the previews repeat it for the mouse. */}
          <div class="previews" aria-hidden="true">
            <For each={previews}>
              {(preview) => (
                <button
                  type="button"
                  tabindex={-1}
                  class="preview"
                  data-current={appearance() === preview.value ? '' : undefined}
                  onClick={() => setAppearance(preview.value)}
                >
                  <span class={preview.swatchClass} />
                  {preview.label}
                </button>
              )}
            </For>
          </div>
        </div>
      </section>
    </>
  )
}

Appearance.layout = [AppLayout, SettingsLayout]
