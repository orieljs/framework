import { Limit, RateLimiter, Route } from '@orieljs/framework'
import { AuthenticatedSessionController } from '../app/Http/Controllers/Auth/AuthenticatedSessionController'
import { ConfirmablePasswordController } from '../app/Http/Controllers/Auth/ConfirmablePasswordController'
import { EmailVerificationNotificationController } from '../app/Http/Controllers/Auth/EmailVerificationNotificationController'
import { EmailVerificationPromptController } from '../app/Http/Controllers/Auth/EmailVerificationPromptController'
import { NewPasswordController } from '../app/Http/Controllers/Auth/NewPasswordController'
import { PasswordResetLinkController } from '../app/Http/Controllers/Auth/PasswordResetLinkController'
import { RegisteredUserController } from '../app/Http/Controllers/Auth/RegisteredUserController'
import { TwoFactorChallengeController } from '../app/Http/Controllers/Auth/TwoFactorChallengeController'
import { VerifyEmailController } from '../app/Http/Controllers/Auth/VerifyEmailController'

// Five two-factor codes a minute for each account logging in, from wherever they come (Fortify's two-factor limiter).
RateLimiter.for('two-factor', (request) => Limit.perMinute(5).by(String(request.session().get('login.email', request.ip() ?? ''))))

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

Route.middleware(['guest', 'two-factor.challenge']).group(() => {
  Route.get('two-factor-challenge', [TwoFactorChallengeController, 'create']).name('two-factor.login')

  Route.post('two-factor-challenge', [TwoFactorChallengeController, 'store'])
    .middleware('throttle:two-factor')
    .name('two-factor.login.store')
})

Route.middleware('auth').group(() => {
  Route.get('verify-email', EmailVerificationPromptController).name('verification.notice')

  Route.get('verify-email/{id}/{hash}', VerifyEmailController)
    .middleware(['signed', 'throttle:6,1'])
    .name('verification.verify')

  Route.post('email/verification-notification', [EmailVerificationNotificationController, 'store'])
    .middleware('throttle:6,1')
    .name('verification.send')

  Route.get('confirm-password', [ConfirmablePasswordController, 'show']).name('password.confirm')

  Route.post('confirm-password', [ConfirmablePasswordController, 'store'])
    .middleware('throttle:6,1')
    .name('password.confirm.store')

  Route.post('logout', [AuthenticatedSessionController, 'destroy']).name('logout')
})
