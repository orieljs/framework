import AppearanceSwitch from '@/components/AppearanceSwitch'
import { useAppearance } from '@/hooks/useAppearance'
import AppLayout from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'
import type { Appearance as Choice } from '@/appearance'

const previews: { value: Choice; label: string; swatchClass: string }[] = [
  { value: 'light', label: 'Light', swatchClass: 'preview-swatch preview-light' },
  { value: 'dark', label: 'Dark', swatchClass: 'preview-swatch preview-dark' },
  { value: 'system', label: 'System', swatchClass: 'preview-swatch preview-system' },
]

export default function Appearance() {
  const [appearance, setAppearance] = useAppearance()

  return (
    <AppLayout title="Appearance settings">
      <SettingsLayout>
        <section className="card section">
          <div className="grid content-start gap-1">
            <h2 className="section-title">Appearance settings</h2>
            <p className="description">Update your account's appearance settings</p>
          </div>

          <div className="form">
            <AppearanceSwitch />
            {/* The switch above is the control; the previews repeat it for the mouse. */}
            <div className="previews" aria-hidden="true">
              {previews.map(({ value, label, swatchClass }) => (
                <button
                  key={value}
                  type="button"
                  tabIndex={-1}
                  className="preview"
                  data-current={appearance === value ? '' : undefined}
                  onClick={() => setAppearance(value)}
                >
                  <span className={swatchClass} />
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
