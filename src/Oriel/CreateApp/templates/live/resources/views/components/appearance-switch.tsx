import { appearance } from '../../../app/Http/Middleware/HandleAppearance'
import Icon, { type IconName } from './icon'

const choices: { value: 'light' | 'dark' | 'system'; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'system', label: 'System', icon: 'monitor' },
]

/**
 * The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
 * The current choice is the pressed button. A click is handled in the browser, through the button's data-appearance:
 * the page's script calls setAppearance() with it and presses the matching buttons.
 */
export default function AppearanceSwitch({ icons = false }: { icons?: boolean }) {
  const current = appearance()

  return (
    <div class={icons ? 'seg seg-icons' : 'seg'} role="group" aria-label={icons ? 'Theme' : 'Appearance'}>
      {choices.map(({ value, label, icon }) => (
        <button
          type="button"
          data-appearance={value}
          aria-pressed={current === value ? 'true' : 'false'}
          aria-label={icons ? `${label} theme` : undefined}
          title={icons ? label : undefined}
        >
          {icons ? <Icon name={icon} /> : label}
        </button>
      ))}
    </div>
  )
}
