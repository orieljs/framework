import { Route } from '@orieljs/framework'
import { PasswordController } from '../app/Http/Controllers/Settings/PasswordController'
import { ProfileController } from '../app/Http/Controllers/Settings/ProfileController'
import { TwoFactorController } from '../app/Http/Controllers/Settings/TwoFactorController'

Route.middleware('auth').group(() => {
  Route.redirect('settings', '/settings/profile')

  Route.get('settings/profile', [ProfileController, 'edit']).name('profile.edit')
  Route.patch('settings/profile', [ProfileController, 'update']).name('profile.update')
  Route.delete('settings/profile', [ProfileController, 'destroy']).name('profile.destroy')

  Route.get('settings/password', [PasswordController, 'edit']).name('password.edit')
  Route.put('settings/password', [PasswordController, 'update']).middleware('throttle:6,1').name('password.update')

  Route.inertia('settings/appearance', 'Settings/Appearance').name('appearance.edit')
})

// The two-factor settings, and the JSON the page fetches (the setup key, the QR code and the recovery codes), behind a
// recent password confirmation. The page's props hold no secret, so its history needs no encryption.
Route.middleware(['auth', 'password.confirm']).group(() => {
  Route.get('settings/two-factor', [TwoFactorController, 'show']).name('two-factor.show')
  Route.post('settings/two-factor', [TwoFactorController, 'enable']).name('two-factor.enable')
  Route.delete('settings/two-factor', [TwoFactorController, 'disable']).name('two-factor.disable')
  Route.post('settings/two-factor/confirm', [TwoFactorController, 'confirm']).name('two-factor.confirm')
  Route.post('settings/two-factor/recovery-codes', [TwoFactorController, 'regenerate']).name('two-factor.regenerate-recovery-codes')
  Route.get('settings/two-factor/qr-code', [TwoFactorController, 'qrCode']).name('two-factor.qr-code')
  Route.get('settings/two-factor/secret-key', [TwoFactorController, 'secretKey']).name('two-factor.secret-key')
  Route.get('settings/two-factor/recovery-codes', [TwoFactorController, 'recoveryCodes']).name('two-factor.recovery-codes')
})
