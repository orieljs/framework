import type { ErrorKind, OrielError } from '@orieljs/contracts'

/** A Live programming error (unsupported state, a missing root element, an unknown component): a 500. */
export class LiveError extends Error implements OrielError {
  override readonly name: string = 'LiveError'
  readonly kind: ErrorKind = 'Server'
  readonly status: number = 500
}

/** A snapshot whose checksum doesn't match (tampered with, or signed with another APP_KEY). Nothing is hydrated. */
export class CorruptComponentPayloadError extends LiveError {
  override readonly name: string = 'CorruptComponentPayloadError'
  override readonly kind: ErrorKind = 'Authorization'
  override readonly status: number = 403

  constructor(component = 'unknown') {
    super(`Live encountered corrupt data when trying to hydrate the [${component}] component.`)
  }
}

/** The browser asked for a method that isn't a public action of the component. */
export class MethodNotCallableError extends LiveError {
  override readonly name: string = 'MethodNotCallableError'
  override readonly kind: ErrorKind = 'Authorization'
  override readonly status: number = 403

  constructor(method: string, component: string) {
    super(`Unable to call component method. Public method [${method}] not found on component [${component}].`)
  }
}

/** The browser tried to set a property that is locked, computed, private (`_x`) or not declared. */
export class PropertyNotUpdatableError extends LiveError {
  override readonly name: string = 'PropertyNotUpdatableError'
  override readonly kind: ErrorKind = 'Authorization'
  override readonly status: number = 403

  constructor(path: string, component: string) {
    super(`Cannot update property [${path}] on component [${component}]: it is not a public, unlocked property.`)
  }
}

/** A snapshot names a component that isn't registered. */
export class LiveComponentNotFoundError extends LiveError {
  override readonly name: string = 'LiveComponentNotFoundError'
  override readonly kind: ErrorKind = 'Http'
  override readonly status: number = 404

  constructor(component: string) {
    super(`Unable to find component: [${component}].`)
  }
}

/** An update request without the X-Oriel-Live header or with a malformed body. */
export class InvalidLiveRequestError extends LiveError {
  override readonly name: string = 'InvalidLiveRequestError'
  override readonly kind: ErrorKind = 'Http'
  override readonly status: number = 400
}
