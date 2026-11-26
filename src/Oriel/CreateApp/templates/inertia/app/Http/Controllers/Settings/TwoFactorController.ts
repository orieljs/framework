import { inertia, redirect, request, TwoFactor, ValidationException } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

/** A QR code's SVG as an image URL: an `<img>` shows it in every kit, with nothing to sanitize. */
const imageUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

export class TwoFactorController extends Controller {
  /** Show the user's two-factor settings page: the app being set up, and recovery codes once, after a change. */
  async show() {
    const user = (await request().user<User>())!
    const setup = await TwoFactor.appSetup(user)

    return inertia('Settings/TwoFactor', {
      enabled: TwoFactor.hasApp(user),
      setup: setup === undefined ? null : { qrCode: imageUrl(setup.svg), secret: setup.secret },
      recoveryCodes: request().session().get<string[] | undefined>('recoveryCodes') ?? null,
    })
  }

  /** Start setting up an authenticator app: a new secret and its QR code, until a code confirms it. */
  async enable() {
    const user = (await request().user<User>())!

    if (!TwoFactor.hasApp(user)) {
      await TwoFactor.enableApp(user)
    }

    return redirect().route('two-factor.show')
  }

  /** Confirm the app with a code from it, and show a fresh set of recovery codes. */
  async confirm() {
    const user = (await request().user<User>())!
    const { code } = await request().validate({ code: ['required', 'string'] })

    if (!(await TwoFactor.confirmApp(user, code))) {
      throw ValidationException.withMessages({
        code: 'The provided two-factor authentication code was invalid.',
      })
    }

    request().session().flash('recoveryCodes', await TwoFactor.regenerateRecoveryCodes(user))

    return redirect().route('two-factor.show')
  }

  /** Turn two-factor off (or stop setting it up): the user logs in with their password alone. */
  async disable() {
    await TwoFactor.disableApp((await request().user<User>())!)

    return redirect().route('two-factor.show')
  }

  /** Replace the recovery codes, and show the new ones. */
  async regenerate() {
    const user = (await request().user<User>())!

    if (TwoFactor.hasApp(user)) {
      request().session().flash('recoveryCodes', await TwoFactor.regenerateRecoveryCodes(user))
    }

    return redirect().route('two-factor.show')
  }
}
