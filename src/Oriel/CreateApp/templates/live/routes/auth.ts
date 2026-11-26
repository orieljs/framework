import { Route } from '@orieljs/framework'
import { VerifyEmailController } from '../app/Http/Controllers/Auth/VerifyEmailController'
import ConfirmPassword from '../app/Live/Auth/ConfirmPassword'
import ForgotPassword from '../app/Live/Auth/ForgotPassword'
import Login from '../app/Live/Auth/Login'
import Register from '../app/Live/Auth/Register'
import ResetPassword from '../app/Live/Auth/ResetPassword'
import TwoFactorChallenge from '../app/Live/Auth/TwoFactorChallenge'
import VerifyEmail from '../app/Live/Auth/VerifyEmail'

Route.middleware('guest').group(() => {
  Route.get('login', Login).name('login')

  Route.get('register', Register).name('register')

  Route.get('forgot-password', ForgotPassword).name('password.request')

  Route.get('reset-password/{token}', ResetPassword).name('password.reset')
})

Route.middleware(['guest', 'two-factor.challenge']).group(() => {
  Route.get('two-factor-challenge', TwoFactorChallenge).name('two-factor.login')
})

Route.middleware('auth').group(() => {
  Route.get('verify-email', VerifyEmail).name('verification.notice')

  Route.get('confirm-password', ConfirmPassword).name('password.confirm')

  Route.get('verify-email/{id}/{hash}', VerifyEmailController)
    .middleware(['signed', 'throttle:6,1'])
    .name('verification.verify')
})
