import { Route } from '@orieljs/framework'
import Password from '../app/Live/Settings/Password'
import Profile from '../app/Live/Settings/Profile'

Route.middleware('auth').group(() => {
  Route.redirect('settings', '/settings/profile')

  Route.get('settings/profile', Profile).name('profile.edit')
  Route.get('settings/password', Password).name('password.edit')
  Route.view('settings/appearance', 'settings.appearance').name('appearance.edit')
})
