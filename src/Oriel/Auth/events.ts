import type { Authenticatable, Credentials, HttpRequest, MustVerifyEmail } from '@orieljs/contracts'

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

/** Fired after a user is logged out on this device only; their other sessions and remember token are untouched. */
export class CurrentDeviceLogout {
  constructor(readonly guard: string, readonly user: Authenticatable | undefined) {}
}

/** Fired by logoutOtherDevices(), once the password is rehashed: the user's other sessions end on their next request. */
export class OtherDeviceLogout {
  constructor(readonly guard: string, readonly user: Authenticatable) {}
}

/** Fired after a password reset. */
export class PasswordReset {
  constructor(readonly user: Authenticatable) {}
}

/** Fired by the registration action after a user signs up; the default listener sends the verification mail. */
export class Registered {
  constructor(readonly user: Authenticatable) {}
}

/** Fired when a user verifies their email address. */
export class Verified {
  constructor(readonly user: Authenticatable & MustVerifyEmail) {}
}

/** Fired when a login is refused for too many attempts (the starter kits' LoginRequest). */
export class Lockout {
  constructor(readonly request: HttpRequest) {}
}
