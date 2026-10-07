import { request, Route } from '@orieljs/framework'
import { AuthenticatedSessionController } from '../app/Http/Controllers/Auth/AuthenticatedSessionController'
import { NewPasswordController } from '../app/Http/Controllers/Auth/NewPasswordController'
import { PasswordResetLinkController } from '../app/Http/Controllers/Auth/PasswordResetLinkController'
import { RegisteredUserController } from '../app/Http/Controllers/Auth/RegisteredUserController'

Route.middleware('throttle:60,1').group(() => {
  Route.post('/register', [RegisteredUserController, 'store']).name('register')

  Route.post('/login', [AuthenticatedSessionController, 'store']).name('login')

  Route.post('/forgot-password', [PasswordResetLinkController, 'store']).name('password.email')

  Route.post('/reset-password', [NewPasswordController, 'store']).name('password.store')
})

Route.middleware('auth:token').group(() => {
  Route.get('/user', () => request().user()).name('user')

  Route.post('/logout', [AuthenticatedSessionController, 'destroy']).name('logout')
})
