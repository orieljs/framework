import AppearanceSwitch from '@/components/AppearanceSwitch'
import { useAppearance } from '@/hooks/useAppearance'
import AppLayout from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'
import type { Appearance as Choice } from '@/appearance'

const previews: { value: Choice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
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
              {previews.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  tabIndex={-1}
                  className="preview"
                  data-current={appearance === value ? '' : undefined}
                  onClick={() => setAppearance(value)}
                >
                  <span className={`preview-swatch preview-${value}`} />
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
