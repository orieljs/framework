import { appearance } from '../../../app/Http/Middleware/HandleAppearance'
import AppearanceSwitch from '../components/appearance-switch'
import AppLayout from '../components/layouts/app'
import SettingsLayout from '../components/settings/layout'

const previews = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const

/** Settings → Appearance, a plain view: the switch and its previews work in the browser (resources/js/app.ts). */
export default function Appearance() {
  const current = appearance()

  return (
    <AppLayout title="Appearance settings">
      <SettingsLayout current="appearance.edit">
        <section class="card section">
          <div class="grid content-start gap-1">
            <h2 class="section-title">Appearance settings</h2>
            <p class="description">Update your account's appearance settings</p>
          </div>

          <div class="form">
            <AppearanceSwitch />
            {/* The switch above is the control; the previews repeat it for the mouse. */}
            <div class="previews" aria-hidden="true">
              {previews.map(({ value, label }) => (
                <button type="button" tabindex="-1" class="preview" data-appearance={value} data-current={current === value ? '' : undefined}>
                  <span class={`preview-swatch preview-${value}`}></span>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </SettingsLayout>
    </AppLayout>
  )
}
