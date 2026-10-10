/**
 * The starter-kit contract: what every browser kit renders (Laravel's v1.0.1 starter kits). The specs find elements
 * by role and by these strings, so the six kits pass one spec unchanged.
 */

/** Paths of the web routes. */
export const URLS = {
  home: '/',
  dashboard: '/dashboard',
  login: '/login',
  register: '/register',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  verifyEmail: '/verify-email',
  settings: '/settings',
  profile: '/settings/profile',
  password: '/settings/password',
  logout: '/logout',
} as const

/** Page and section headings (h1/h2). */
export const HEADINGS = {
  login: 'Log in to your account',
  register: 'Create an account',
  forgotPassword: 'Forgot password',
  resetPassword: 'Reset password',
  verifyEmail: 'Verify email',
  dashboard: 'Dashboard',
  profile: 'Profile information',
  deleteAccount: 'Delete account',
  password: 'Update password',
} as const

/** Field labels (every field has a <label for>). */
export const LABELS = {
  name: 'Name',
  email: 'Email address',
  /** The reset-password page labels its email field "Email". */
  resetEmail: 'Email',
  password: 'Password',
  confirmPassword: 'Confirm password',
  remember: 'Remember me',
  currentPassword: 'Current password',
  newPassword: 'New password',
} as const

/** <button> names. */
export const BUTTONS = {
  login: 'Log in',
  register: 'Create account',
  sendResetLink: 'Email password reset link',
  resetPassword: 'Reset password',
  resendVerification: 'Resend verification email',
  logout: 'Log out',
  save: 'Save',
  savePassword: 'Save password',
  deleteAccount: 'Delete account',
} as const

/** Link names. */
export const LINKS = {
  forgotPassword: 'Forgot password?',
  signUp: 'Sign up',
  logIn: 'Log in',
  /** The forgot-password page's "Or, return to log in". */
  returnToLogIn: 'log in',
  dashboard: 'Dashboard',
  settings: 'Settings',
  profileTab: 'Profile',
  passwordTab: 'Password',
  /** The welcome page, for guests (with Log in) once the app has a login route. */
  register: 'Register',
} as const

/** The accessible names of the two navs: the header's and the settings tabs'. */
export const NAVS = {
  main: 'Main',
  settings: 'Settings',
} as const

/** Status and error messages. */
export const MESSAGES = {
  failed: 'These credentials do not match our records.',
  resetLinkSent: 'A reset link will be sent if the account exists.',
  passwordReset: 'Your password has been reset.',
  verificationLinkSent: 'A new verification link has been sent to the email address you provided during registration.',
  saved: 'Saved',
  wrongPassword: 'The password is incorrect.',
} as const

/** Each page's own title (its Head, `<svelte:head>`, Angular's Title or Live's `static title`). */
export const TITLES = {
  login: 'Log in',
  register: 'Register',
  forgotPassword: 'Forgot password',
  resetPassword: 'Reset password',
  verifyEmail: 'Email verification',
  dashboard: 'Dashboard',
  profile: 'Profile settings',
  password: 'Password settings',
} as const

/** The document title: the page's title, an en dash, the app's name (VITE_APP_NAME, or config `app.name` in Live). */
export const tabTitle = (title: string, appName: string): string => `${title} – ${appName}`

/** The mail subjects the specs open from the mail log. */
export const MAIL_SUBJECTS = {
  verifyEmail: 'Verify Email Address',
  resetPassword: 'Reset Password Notification',
} as const

/** The password every spec user starts with. */
export const PASSWORD = 'password-1234'
