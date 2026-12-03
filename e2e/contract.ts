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
  appearance: '/settings/appearance',
  twoFactor: '/settings/two-factor',
  /** The JSON the Inertia kits' two-factor page fetches. */
  twoFactorQrCode: '/settings/two-factor/qr-code',
  twoFactorSecretKey: '/settings/two-factor/secret-key',
  twoFactorRecoveryCodes: '/settings/two-factor/recovery-codes',
  confirmPassword: '/confirm-password',
  twoFactorChallenge: '/two-factor-challenge',
  logout: '/logout',
} as const

/** Page and section headings (h1/h2). */
export const HEADINGS = {
  login: 'Log in to your account',
  register: 'Create an account',
  forgotPassword: 'Forgot password',
  resetPassword: 'Reset password',
  verifyEmail: 'Verify email',
  /** The dashboard greets the user by first name (every spec user is USER.name). */
  dashboard: 'Welcome back, Ada',
  profile: 'Profile information',
  deleteAccount: 'Delete account',
  password: 'Update password',
  appearance: 'Appearance settings',
  confirmPassword: 'Confirm your password',
  twoFactor: 'Two-factor authentication',
  /** The two-factor challenge, asking for a code from the app; "Use a recovery code" turns it into recoveryChallenge. */
  challenge: 'Authentication code',
  recoveryChallenge: 'Recovery code',
  /** The dashboard's checklist card, in the local environment. */
  gettingStarted: 'Get started',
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
  /** The authenticator app's secret, read-only, with a Copy button beside it. */
  setupKey: 'Setup key',
  /** A code from the authenticator app (the settings page's and the challenge's). */
  code: 'Code',
  recoveryCode: 'Recovery code',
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
  /** Settings → Appearance's switch (the top bar's icon buttons are "Light theme", "Dark theme", "System theme"). */
  light: 'Light',
  dark: 'Dark',
  system: 'System',
  confirmPassword: 'Confirm password',
  enableTwoFactor: 'Enable two-factor',
  /** Confirms the app with its first code; Cancel beside it stops setting it up. */
  confirmCode: 'Confirm',
  cancel: 'Cancel',
  regenerateCodes: 'Regenerate recovery codes',
  disableTwoFactor: 'Disable two-factor',
  /** The two-factor challenge's submit, and its switches between a code and a recovery code. */
  continue: 'Continue',
  useRecoveryCode: 'Use a recovery code',
  useCode: 'Use an authentication code',
} as const

/** Link names. */
export const LINKS = {
  forgotPassword: 'Forgot password?',
  /** The login page's "New here? Create an account". */
  signUp: 'Create an account',
  logIn: 'Log in',
  /** The forgot-password page's "Or, return to log in". */
  returnToLogIn: 'log in',
  dashboard: 'Dashboard',
  settings: 'Settings',
  profileTab: 'Profile',
  passwordTab: 'Password',
  appearanceTab: 'Appearance',
  /** Between Password and Appearance, as Laravel's kits. */
  twoFactorTab: 'Two-factor',
  /** Saves the recovery codes as recovery-codes.txt. */
  downloadCodes: 'Download codes',
  /** The welcome page, for guests (with Log in) once the app has a login route. */
  register: 'Register',
} as const

/** The accessible names of the two navs: the sidebar's (also in the phone's menu) and the settings tabs'. */
export const NAVS = {
  main: 'Main',
  settings: 'Settings',
} as const

/** The signed-in pages' menus, native <details> disclosures: the user menu (Profile, Settings, Log out), the phone's. */
export const MENUS = {
  user: 'details[data-menu="user"]',
  navigation: 'details[data-menu="navigation"]',
} as const

/** The user every spec registers. */
export const USER = { name: 'Ada Example', firstName: 'Ada' } as const

/** Status and error messages. */
export const MESSAGES = {
  failed: 'These credentials do not match our records.',
  resetLinkSent: 'A reset link will be sent if the account exists.',
  passwordReset: 'Your password has been reset.',
  verificationLinkSent: 'A new verification link has been sent to the email address you provided during registration.',
  saved: 'Saved',
  wrongPassword: 'The password is incorrect.',
  /** Live's Delete account asks with the browser's dialog first (o:confirm). */
  confirmDelete: 'Are you sure you want to delete your account?',
  /** A Copy button's label for two seconds after a copy, also said in the polite live region beside it. */
  copied: 'Copied',
  /** The dashboard's progress line, in the local environment. */
  steps: (done: number) => `${done} of 5 steps done. Each one ticks itself off.`,
  passwordIncorrect: 'The provided password is incorrect.',
  invalidCode: 'The provided two-factor authentication code was invalid.',
  invalidRecoveryCode: 'The provided two-factor recovery code was invalid.',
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
  appearance: 'Appearance settings',
  confirmPassword: 'Confirm password',
  twoFactorChallenge: 'Two-factor authentication',
  twoFactor: 'Two-factor settings',
} as const

/** The two-factor settings page's QR code (an img with a data: URL) and its recovery codes (a list), by accessible name. */
export const TWO_FACTOR = {
  qrCode: 'QR code',
  recoveryCodes: 'Recovery codes',
  /** The file Download codes saves. */
  codesFile: 'recovery-codes.txt',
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
