import { Component, inject } from '@angular/core'
import { AppearanceSwitch } from '@/components/AppearanceSwitch.component'
import { AppLayout } from '@/layouts/AppLayout.component'
import { SettingsLayout } from '@/layouts/SettingsLayout.component'
import { AppearanceService } from '@/services/appearance.service'
import { PageTitleService } from '@/services/page-title.service'
import type { Appearance as Choice } from '@/appearance'

const previews: readonly { value: Choice; label: string; swatchClass: string }[] = [
  { value: 'light', label: 'Light', swatchClass: 'preview-swatch preview-light' },
  { value: 'dark', label: 'Dark', swatchClass: 'preview-swatch preview-dark' },
  { value: 'system', label: 'System', swatchClass: 'preview-swatch preview-system' },
]

@Component({
  selector: 'appearance-page',
  imports: [AppearanceSwitch],
  host: { class: 'contents' },
  template: `
    <section class="card section">
      <div class="grid content-start gap-1">
        <h2 class="section-title">Appearance settings</h2>
        <p class="description">Update your account's appearance settings</p>
      </div>

      <div class="form">
        <appearance-switch />
        <!-- The switch above is the control; the previews repeat it for the mouse. -->
        <div class="previews" aria-hidden="true">
          @for (preview of previews; track preview.value) {
            <button
              type="button"
              tabindex="-1"
              class="preview"
              [attr.data-current]="appearance.appearance() === preview.value ? '' : null"
              (click)="appearance.set(preview.value)"
            >
              <span [class]="preview.swatchClass"></span>
              {{ preview.label }}
            </button>
          }
        </div>
      </div>
    </section>
  `,
})
export default class Appearance {
  static layout = [AppLayout, SettingsLayout]

  protected readonly appearance = inject(AppearanceService)
  protected readonly previews = previews

  constructor() {
    inject(PageTitleService).set('Appearance settings')
  }
}
