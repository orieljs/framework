import { Auth, Inertia, inertia, redirect, request } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { ProfileUpdateRequest } from '../../Requests/Settings/ProfileUpdateRequest'
import { Controller } from '../Controller'

export class ProfileController extends Controller {
  /** Show the user's profile settings page. */
  edit() {
    return inertia('Settings/Profile', {
      // Users verify their email address (the dashboard is behind `verified`).
      mustVerifyEmail: true,
      status: request().session().get<string | undefined>('status'),
    })
  }

  /** Update the user's profile settings. */
  async update() {
    const user = request().user<User>()!
    user.fill(await ProfileUpdateRequest.validate<{ name: string; email: string }>())

    if (user.isDirty('email')) {
      user.email_verified_at = null
    }

    await user.save()

    return redirect().route('profile.edit')
  }

  /** Delete the user's account. */
  async destroy() {
    await request().validate({
      password: ['required', 'current_password'],
    })

    const user = request().user<User>()!

    await Auth.logout()

    await user.delete()

    await request().session().invalidate()
    request().session().regenerateToken()

    return Inertia.location('/')
  }
}
