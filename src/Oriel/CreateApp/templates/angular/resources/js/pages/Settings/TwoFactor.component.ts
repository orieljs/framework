import { ChangeDetectorRef, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core'
import { route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AppLayout } from '@/layouts/AppLayout.component'
import { SettingsLayout } from '@/layouts/SettingsLayout.component'
import { fetchRecoveryCodes, fetchSetup, whilePageShown, type TwoFactorSetup } from '@/lib/two-factor'
import { PageTitleService } from '@/services/page-title.service'

@Component({
  selector: 'two-factor-page',
  imports: [InputError],
  host: { class: 'contents' },
  template: `
    <section class="card section">
      <div class="grid content-start gap-1">
        <h2 class="section-title">Two-factor authentication</h2>
        <p class="description">Ask for a code from your authenticator app as well as your password when you log in</p>
      </div>
      <div class="form">
        @if (enabled()) {
          <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
          @if (codes(); as codes) {
            <div class="grid gap-3">
              <p class="description">
                Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
                aren't shown again.
              </p>
              <ul role="list" aria-label="Recovery codes" class="recovery-codes">
                @for (code of codes; track code) {
                  <li>{{ code }}</li>
                }
              </ul>
              <div class="actions">
                <a class="btn btn-quiet btn-sm" [href]="codesFile()" download="recovery-codes.txt">Download codes</a>
              </div>
            </div>
          }
          <div class="actions">
            <button type="button" class="btn btn-quiet" [disabled]="actions.processing" (click)="regenerate()">Regenerate recovery codes</button>
            <button type="button" class="btn btn-danger" [disabled]="actions.processing" (click)="disable()">Disable two-factor</button>
          </div>
        } @else if (settingUp()) {
          <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
          @if (setup(); as setup) {
            <img class="qr-code" [src]="setup.qrCode" alt="QR code" width="192" height="192" />
            <div class="field">
              <label class="label" for="setup_key">Setup key</label>
              <div class="setup-key">
                <input class="input" id="setup_key" readonly [value]="setup.secretKey" />
                <button type="button" class="btn btn-quiet btn-sm" (click)="copy(setup.secretKey)">{{ copied() ? 'Copied' : 'Copy' }}</button>
                <span class="sr-only" aria-live="polite">{{ copied() ? 'Copied' : '' }}</span>
              </div>
            </div>
          }
          <form class="grid gap-4" (submit)="confirm($event)">
            <div class="field">
              <label class="label" for="code">Code</label>
              <input
                #codeInput
                class="input"
                id="code"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                required
                [value]="confirmation.data.code"
                (input)="confirmation.setData('code', codeInput.value)"
                [attr.aria-invalid]="confirmation.errors.code ? 'true' : null"
                [attr.aria-describedby]="confirmation.errors.code ? 'code-error' : null"
              />
              <input-error [id]="'code-error'" [message]="confirmation.errors.code" />
            </div>
            <div class="actions">
              <button type="submit" class="btn" [disabled]="confirmation.processing">Confirm</button>
              <button type="button" class="btn btn-ghost" [disabled]="actions.processing" (click)="disable()">Cancel</button>
            </div>
          </form>
        } @else {
          <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
          <div class="actions">
            <button type="button" class="btn" [disabled]="actions.processing" (click)="enable()">Enable two-factor</button>
          </div>
        }
      </div>
    </section>
  `,
})
export default class TwoFactor {
  static layout = [AppLayout, SettingsLayout]

  readonly enabled = input.required<boolean>()
  readonly settingUp = input(false)
  readonly showRecoveryCodes = input(false)

  // Fetched, never props: the setup key and QR code while setting up, the recovery codes once after a change.
  protected readonly setup = signal<TwoFactorSetup | null>(null)
  protected readonly codes = signal<string[] | null>(null)
  private asked = 0

  protected readonly actions = useForm({})
  protected readonly confirmation = useForm({ code: '' })

  // The recovery codes as recovery-codes.txt, one a line.
  protected readonly codesFile = computed(() => `data:text/plain;charset=utf-8,${encodeURIComponent(`${(this.codes() ?? []).join('\n')}\n`)}`)

  // The setup key's Copy button says "Copied" for two seconds, also in the polite live region after it.
  protected readonly copied = signal(false)
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    inject(PageTitleService).set('Two-factor settings')
    const changes = inject(ChangeDetectorRef)
    // Reading the inputs runs this again when they change; the fetch itself isn't tracked.
    effect(() => {
      this.enabled()
      this.settingUp()
      this.showRecoveryCodes()
      untracked(() => this.load())
    })
    // Put away for Back, the page drops what it fetched before it freezes; brought back, it fetches again.
    const stop = whilePageShown(
      () => {
        this.setup.set(null)
        this.codes.set(null)
        changes.detectChanges()
      },
      () => this.load(),
    )
    inject(DestroyRef).onDestroy(() => {
      this.asked++
      stop()
      clearTimeout(this.timer)
    })
  }

  /** Fetches what the props say the page shows; an answer that arrives after they changed, or after the page went, is dropped. */
  private load(): void {
    const ask = ++this.asked
    if (this.settingUp()) void fetchSetup().then((value) => ask === this.asked && this.setup.set(value ?? null))
    else this.setup.set(null)
    if (this.enabled() && this.showRecoveryCodes()) void fetchRecoveryCodes().then((value) => ask === this.asked && this.codes.set(value ?? null))
    else this.codes.set(null)
  }

  protected enable(): void {
    this.actions.post(route('two-factor.enable'), { preserveScroll: true, preserveState: false })
  }

  protected confirm(event: SubmitEvent): void {
    event.preventDefault()
    this.confirmation.post(route('two-factor.confirm'), { preserveScroll: true, preserveState: 'errors', onFinish: () => this.confirmation.reset() })
  }

  protected regenerate(): void {
    this.actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true, preserveState: false })
  }

  protected disable(): void {
    this.actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })
  }

  protected copy(secret: string): void {
    void navigator.clipboard?.writeText(secret).then(
      () => {
        this.copied.set(true)
        clearTimeout(this.timer)
        this.timer = setTimeout(() => this.copied.set(false), 2000)
      },
      () => {},
    )
  }
}
