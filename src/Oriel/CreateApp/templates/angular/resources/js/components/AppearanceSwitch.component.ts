import { booleanAttribute, Component, inject, input } from '@angular/core'
import { Icon, type IconName } from '@/components/Icon.component'
import { AppearanceService } from '@/services/appearance.service'
import type { Appearance } from '@/appearance'

const choices: readonly { value: Appearance; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'system', label: 'System', icon: 'monitor' },
]

/**
 * The Light / Dark / System switch: icons in the top bar (`<appearance-switch icons />`, named "Light theme", ...),
 * words on Settings → Appearance. The current choice is the pressed button.
 */
@Component({
  selector: 'appearance-switch',
  imports: [Icon],
  host: { class: 'contents' },
  template: `
    <div class="seg" [class.seg-icons]="icons()" role="group" [attr.aria-label]="icons() ? 'Theme' : 'Appearance'">
      @for (choice of choices; track choice.value) {
        <button
          type="button"
          [attr.aria-pressed]="appearance.appearance() === choice.value"
          [attr.aria-label]="icons() ? choice.label + ' theme' : null"
          [attr.title]="icons() ? choice.label : null"
          (click)="appearance.set(choice.value)"
        >
          @if (icons()) {
            <svg [icon]="choice.icon"></svg>
          } @else {
            {{ choice.label }}
          }
        </button>
      }
    </div>
  `,
})
export class AppearanceSwitch {
  readonly icons = input(false, { transform: booleanAttribute })

  protected readonly appearance = inject(AppearanceService)
  protected readonly choices = choices
}
