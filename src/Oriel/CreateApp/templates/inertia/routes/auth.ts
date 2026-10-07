import { Route } from '@orieljs/framework'
import { AuthenticatedSessionController } from '../app/Http/Controllers/Auth/AuthenticatedSessionController'
import { EmailVerificationNotificationController } from '../app/Http/Controllers/Auth/EmailVerificationNotificationController'
import { EmailVerificationPromptController } from '../app/Http/Controllers/Auth/EmailVerificationPromptController'
import { NewPasswordController } from '../app/Http/Controllers/Auth/NewPasswordController'
import { PasswordResetLinkController } from '../app/Http/Controllers/Auth/PasswordResetLinkController'
import { RegisteredUserController } from '../app/Http/Controllers/Auth/RegisteredUserController'
import { VerifyEmailController } from '../app/Http/Controllers/Auth/VerifyEmailController'

Route.middleware('guest').group(() => {
  Route.get('register', [RegisteredUserController, 'create']).name('register')

  Route.post('register', [RegisteredUserController, 'store'])

  Route.get('login', [AuthenticatedSessionController, 'create']).name('login')

  Route.post('login', [AuthenticatedSessionController, 'store'])

  Route.get('forgot-password', [PasswordResetLinkController, 'create']).name('password.request')

  Route.post('forgot-password', [PasswordResetLinkController, 'store']).name('password.email')

  Route.get('reset-password/{token}', [NewPasswordController, 'create']).name('password.reset')

  Route.post('reset-password', [NewPasswordController, 'store']).name('password.store')
})

Route.middleware('auth').group(() => {
  Route.get('verify-email', EmailVerificationPromptController).name('verification.notice')

  Route.get('verify-email/{id}/{hash}', VerifyEmailController)
    .middleware(['signed', 'throttle:6,1'])
    .name('verification.verify')

  Route.post('email/verification-notification', [EmailVerificationNotificationController, 'store'])
    .middleware('throttle:6,1')
    .name('verification.send')

  Route.post('logout', [AuthenticatedSessionController, 'destroy']).name('logout')
})
