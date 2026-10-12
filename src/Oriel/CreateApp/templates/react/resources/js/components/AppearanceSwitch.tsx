import Icon, { type IconName } from '@/components/Icon'
import { useAppearance } from '@/hooks/useAppearance'
import type { Appearance } from '@/appearance'

const choices: { value: Appearance; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'system', label: 'System', icon: 'monitor' },
]

/**
 * The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
 * The current choice is the pressed button.
 */
export default function AppearanceSwitch({ icons = false }: { icons?: boolean }) {
  const [appearance, setAppearance] = useAppearance()

  return (
    <div className={icons ? 'seg seg-icons' : 'seg'} role="group" aria-label={icons ? 'Theme' : 'Appearance'}>
      {choices.map(({ value, label, icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={appearance === value}
          aria-label={icons ? `${label} theme` : undefined}
          title={icons ? label : undefined}
          onClick={() => setAppearance(value)}
        >
          {icons ? <Icon name={icon} /> : label}
        </button>
      ))}
    </div>
  )
}
