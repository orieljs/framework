import { For } from 'solid-js'
import Icon, { type IconName } from '@/components/Icon'
import { useAppearance } from '@/lib/appearance'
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
export default function AppearanceSwitch(props: { icons?: boolean }) {
  const [appearance, setAppearance] = useAppearance()

  return (
    <div class={props.icons ? 'seg seg-icons' : 'seg'} role="group" aria-label={props.icons ? 'Theme' : 'Appearance'}>
      <For each={choices}>
        {(choice) => (
          <button
            type="button"
            aria-pressed={appearance() === choice.value ? 'true' : 'false'}
            aria-label={props.icons ? `${choice.label} theme` : undefined}
            title={props.icons ? choice.label : undefined}
            onClick={() => setAppearance(choice.value)}
          >
            {props.icons ? <Icon name={choice.icon} /> : choice.label}
          </button>
        )}
      </For>
    </div>
  )
}
