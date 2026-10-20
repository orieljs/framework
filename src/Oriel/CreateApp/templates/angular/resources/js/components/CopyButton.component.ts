import { Component, DestroyRef, inject, input, signal } from '@angular/core'

/**
 * A command with a Copy button: `<button copyButton #copy="copyButton" [command]="…"></button>`. It copies the command
 * and says "Copied" for two seconds; where the browser offers no clipboard (plain http) or refuses the write, it stays
 * on "Copy". On the <button> itself, so it stays the checklist row's own grid item: the page puts the polite live
 * region after it, `<span class="sr-only" aria-live="polite">{{ copy.copied() ? 'Copied' : '' }}</span>`.
 */
@Component({
  selector: 'button[copyButton]',
  exportAs: 'copyButton',
  host: { type: 'button', class: 'copy', '(click)': 'copy()' },
  template: `<code>{{ command() }}</code><span class="copy-label">{{ copied() ? 'Copied' : 'Copy' }}</span>`,
})
export class CopyButton {
  readonly command = input.required<string>()

  /** True for two seconds after a copy. */
  readonly copied = signal(false)
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer))
  }

  protected copy(): void {
    void navigator.clipboard?.writeText(this.command()).then(
      () => {
        this.copied.set(true)
        clearTimeout(this.timer)
        this.timer = setTimeout(() => this.copied.set(false), 2000)
      },
      () => {},
    )
  }
}
