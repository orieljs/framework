import type { Authenticatable, Credentials } from '@orieljs/contracts'

/** Fired before credentials are checked. */
export class Attempting {
  constructor(readonly guard: string, readonly credentials: Credentials, readonly remember: boolean) {}
}

/** Fired when credentials are valid, before logging in. */
export class Validated {
  constructor(readonly guard: string, readonly user: Authenticatable) {}
}

/** Fired when an attempt fails. */
export class Failed {
  constructor(readonly guard: string, readonly user: Authenticatable | undefined, readonly credentials: Credentials) {}
}

/** Fired after a user is logged in. */
export class Login {
  constructor(readonly guard: string, readonly user: Authenticatable, readonly remember: boolean) {}
}

/** Fired after a user is logged out. */
export class Logout {
  constructor(readonly guard: string, readonly user: Authenticatable | undefined) {}
}

/** Fired after a password reset. */
export class PasswordReset {
  constructor(readonly user: Authenticatable) {}
}
