import type { Authenticatable } from '@orieljs/contracts'
import type { TwoFactorMethod } from './config'

/** A correct password was asked for its second factor. */
export class TwoFactorChallenged {
  constructor(readonly user: Authenticatable, readonly method: TwoFactorMethod) {}
}

/** A wrong code, or one used already. */
export class TwoFactorFailed {
  constructor(readonly user: Authenticatable, readonly method: TwoFactorMethod) {}
}

/** The second factor was right: the user is logged in. */
export class TwoFactorAuthenticated {
  constructor(readonly user: Authenticatable, readonly method: TwoFactorMethod | 'recovery') {}
}

/** A recovery code was spent. */
export class RecoveryCodeUsed {
  constructor(readonly user: Authenticatable) {}
}

/** The user set up an authenticator app (confirmed with a code). */
export class TwoFactorAppEnabled {
  constructor(readonly user: Authenticatable) {}
}

/** The user removed their authenticator app. */
export class TwoFactorAppDisabled {
  constructor(readonly user: Authenticatable) {}
}
