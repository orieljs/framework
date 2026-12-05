import { abort, inertia, redirect, request, response, TwoFactor, ValidationException } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

/** The setup key, the QR code and the recovery codes are never cached: a browser or proxy keeps none of them. */
const NO_STORE = { 'Cache-Control': 'no-store' }

export class TwoFactorController extends Controller {
  /**
   * Show the user's two-factor settings page. Its props hold no secret: the page fetches the setup key, the QR code
   * and the recovery codes as JSON (below), so none of them reaches the browser's history or the session.
   */
  async show() {
    const user = (await request().user<User>())!
    const enabled = TwoFactor.hasApp(user)

    return inertia('Settings/TwoFactor', {
      enabled,
      settingUp: (await TwoFactor.appSetup(user)) !== undefined,
      showRecoveryCodes: enabled && request().session().get('showRecoveryCodes') === true,
    })
  }

  /** The QR code of the app being set up, and its otpauth:// URL. */
  async qrCode() {
    const setup = await TwoFactor.appSetup((await request().user<User>())!)

    if (setup === undefined) {
      abort(404)
    }

    return response().json({ svg: setup.svg, url: setup.url }, 200, NO_STORE)
  }

  /** The setup key of the app being set up, for typing in by hand. */
  async secretKey() {
    const setup = await TwoFactor.appSetup((await request().user<User>())!)

    if (setup === undefined) {
      abort(404)
    }

    return response().json({ secretKey: setup.secret }, 200, NO_STORE)
  }

  /** The recovery codes of a confirmed app, as they are: a GET never makes new ones. */
  async recoveryCodes() {
    const user = (await request().user<User>())!

    if (!TwoFactor.hasApp(user)) {
      abort(404)
    }

    return response().json(await TwoFactor.storedRecoveryCodes(user), 200, NO_STORE)
  }

  /** Start setting up an authenticator app: a new secret and its QR code, until a code confirms it. */
  async enable() {
    const user = (await request().user<User>())!

    if (!TwoFactor.hasApp(user)) {
      await TwoFactor.enableApp(user)
    }

    return redirect().route('two-factor.show')
  }

  /** Confirm the app with a code from it; it comes with fresh recovery codes, which the page then asks for once. */
  async confirm() {
    const user = (await request().user<User>())!
    const { code } = await request().validate({ code: ['required', 'string'] })

    if (!(await TwoFactor.confirmApp(user, code))) {
      throw ValidationException.withMessages({
        code: 'The provided two-factor authentication code was invalid.',
      })
    }

    request().session().flash('showRecoveryCodes', true)

    return redirect().route('two-factor.show')
  }

  /** Turn two-factor off (or stop setting it up): the user logs in with their password alone. */
  async disable() {
    await TwoFactor.disableApp((await request().user<User>())!)

    return redirect().route('two-factor.show')
  }

  /** Replace the recovery codes; the page then asks for the new ones once. */
  async regenerate() {
    const user = (await request().user<User>())!

    if (TwoFactor.hasApp(user)) {
      await TwoFactor.regenerateRecoveryCodes(user)
      request().session().flash('showRecoveryCodes', true)
    }

    return redirect().route('two-factor.show')
  }
}
