import { Component, request, TwoFactor, ValidationException } from '@orieljs/framework'
import type { User } from '../../Models/User'
import Field from '../../../resources/views/components/field'
import SettingsLayout from '../../../resources/views/components/settings/layout'

/** A QR code's SVG as an image URL: an `<img>` shows it in every kit, with nothing to sanitize. */
const imageUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

export default class TwoFactorSettings extends Component {
  static override title = 'Two-factor settings'

  code = ''
  /** The recovery codes, shown once in the response that made them (not state: a private field). */
  #recoveryCodes: string[] | undefined

  /** Start setting up an authenticator app: a new secret and its QR code, until a code confirms it. */
  async enable(): Promise<void> {
    const user = (await request().user<User>())!

    if (!TwoFactor.hasApp(user)) {
      await TwoFactor.enableApp(user)
    }
  }

  /** Confirm the app with a code from it, and show a fresh set of recovery codes. */
  async confirm(): Promise<void> {
    const user = (await request().user<User>())!
    const { code } = await this.validate({ code: ['required', 'string'] })

    this.reset('code')

    if (!(await TwoFactor.confirmApp(user, code))) {
      throw ValidationException.withMessages({
        code: 'The provided two-factor authentication code was invalid.',
      })
    }

    this.#recoveryCodes = await TwoFactor.regenerateRecoveryCodes(user)
  }

  /** Turn two-factor off (or stop setting it up): the user logs in with their password alone. */
  async disable(): Promise<void> {
    await TwoFactor.disableApp((await request().user<User>())!)

    this.reset('code')
    this.resetErrorBag()
  }

  /** Replace the recovery codes, and show the new ones. */
  async regenerate(): Promise<void> {
    const user = (await request().user<User>())!

    if (TwoFactor.hasApp(user)) {
      this.#recoveryCodes = await TwoFactor.regenerateRecoveryCodes(user)
    }
  }

  async render() {
    const user = (await request().user<User>())!
    const enabled = TwoFactor.hasApp(user)
    const setup = enabled ? undefined : await TwoFactor.appSetup(user)
    const codes = this.#recoveryCodes

    return (
      <SettingsLayout current="two-factor.show">
        <section class="card section">
          <div class="grid content-start gap-1">
            <h2 class="section-title">Two-factor authentication</h2>
            <p class="description">Ask for a code from your authenticator app as well as your password when you log in</p>
          </div>

          <div class="form">
            {enabled ? (
              <>
                <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
                {codes === undefined ? null : (
                  <div class="grid gap-3" data-secret>
                    <p class="description">
                      Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they aren't
                      shown again.
                    </p>
                    <ul role="list" aria-label="Recovery codes" class="recovery-codes">
                      {codes.map((code) => (
                        <li>{code}</li>
                      ))}
                    </ul>
                    <div class="actions">
                      <a class="btn btn-quiet btn-sm" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${codes.join('\n')}\n`)}`} download="recovery-codes.txt">
                        Download codes
                      </a>
                    </div>
                  </div>
                )}
                <div class="actions">
                  <button type="button" class="btn btn-quiet" o:click="regenerate">
                    Regenerate recovery codes
                  </button>
                  <button type="button" class="btn btn-danger" o:click="disable">
                    Disable two-factor
                  </button>
                </div>
              </>
            ) : setup === undefined ? (
              <>
                <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
                <div class="actions">
                  <button type="button" class="btn" o:click="enable">
                    Enable two-factor
                  </button>
                </div>
              </>
            ) : (
              <>
                <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
                <img class="qr-code" src={imageUrl(setup.svg)} alt="QR code" width="192" height="192" data-secret />
                <div class="field" data-secret>
                  <label class="label" for="setup_key">
                    Setup key
                  </label>
                  <div class="setup-key">
                    <input class="input" id="setup_key" readonly value={setup.secret} />
                    {/* The page's script copies data-copy and says "Copied" on the button and in the region after it. */}
                    <button type="button" class="btn btn-quiet btn-sm" data-copy={setup.secret}>
                      Copy
                    </button>
                    <span class="sr-only" aria-live="polite"></span>
                  </div>
                </div>
                <form class="grid gap-4" o:submit="confirm">
                  <Field id="code" label="Code" type="text" inputmode="numeric" autocomplete="one-time-code" required error={this.errors.first('code')} />
                  <div class="actions">
                    <button type="submit" class="btn">
                      Confirm
                    </button>
                    <button type="button" class="btn btn-ghost" o:click="disable">
                      Cancel
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </section>
      </SettingsLayout>
    )
  }
}
