import { Route } from '@orieljs/framework'
import Password from '../app/Live/Settings/Password'
import Profile from '../app/Live/Settings/Profile'
import TwoFactorSettings from '../app/Live/Settings/TwoFactor'

Route.middleware('auth').group(() => {
  Route.redirect('settings', '/settings/profile')

  Route.get('settings/profile', Profile).name('profile.edit')
  Route.get('settings/password', Password).name('password.edit')
  Route.view('settings/appearance', 'settings.appearance').name('appearance.edit')
})

Route.middleware(['auth', 'password.confirm']).group(() => {
  Route.get('settings/two-factor', TwoFactorSettings).name('two-factor.show')
})
