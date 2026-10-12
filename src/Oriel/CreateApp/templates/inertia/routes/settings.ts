import { Route } from '@orieljs/framework'
import { PasswordController } from '../app/Http/Controllers/Settings/PasswordController'
import { ProfileController } from '../app/Http/Controllers/Settings/ProfileController'

Route.middleware('auth').group(() => {
  Route.redirect('settings', '/settings/profile')

  Route.get('settings/profile', [ProfileController, 'edit']).name('profile.edit')
  Route.patch('settings/profile', [ProfileController, 'update']).name('profile.update')
  Route.delete('settings/profile', [ProfileController, 'destroy']).name('profile.destroy')

  Route.get('settings/password', [PasswordController, 'edit']).name('password.edit')
  Route.put('settings/password', [PasswordController, 'update']).middleware('throttle:6,1').name('password.update')

  Route.inertia('settings/appearance', 'Settings/Appearance').name('appearance.edit')
})
