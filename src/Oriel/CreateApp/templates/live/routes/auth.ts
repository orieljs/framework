import { Route } from '@orieljs/framework'
import { VerifyEmailController } from '../app/Http/Controllers/Auth/VerifyEmailController'
import ForgotPassword from '../app/Live/Auth/ForgotPassword'
import Login from '../app/Live/Auth/Login'
import Register from '../app/Live/Auth/Register'
import ResetPassword from '../app/Live/Auth/ResetPassword'
import VerifyEmail from '../app/Live/Auth/VerifyEmail'

Route.middleware('guest').group(() => {
  Route.get('login', Login).name('login')

  Route.get('register', Register).name('register')

  Route.get('forgot-password', ForgotPassword).name('password.request')

  Route.get('reset-password/{token}', ResetPassword).name('password.reset')
})

Route.middleware('auth').group(() => {
  Route.get('verify-email', VerifyEmail).name('verification.notice')

  Route.get('verify-email/{id}/{hash}', VerifyEmailController)
    .middleware(['signed', 'throttle:6,1'])
    .name('verification.verify')
})
