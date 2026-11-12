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

/** An upload or preview URL whose signature is missing, wrong or expired (Livewire's 401). Nothing is read or stored. */
export class InvalidUploadSignatureError extends LiveError {
  override readonly name: string = 'InvalidUploadSignatureError'
  override readonly kind: ErrorKind = 'Http'
  override readonly status: number = 401

  constructor() {
    super('')
  }
}

/** A preview of a temporary upload that is no longer on the disk (cleaned up, or stored and deleted). */
export class TemporaryFileNotFoundError extends LiveError {
  override readonly name: string = 'TemporaryFileNotFoundError'
  override readonly kind: ErrorKind = 'Http'
  override readonly status: number = 404

  constructor(filename: string) {
    super(`Unable to find the temporary upload [${filename}].`)
  }
}

/** temporaryUrl() on an upload whose type has no preview (live.temporary_file_upload.preview_mimes). */
export class FileNotPreviewableError extends LiveError {
  override readonly name: string = 'FileNotPreviewableError'

  constructor(extension: string) {
    super(`File with extension "${extension}" is not previewable. See the live.temporary_file_upload.preview_mimes config.`)
  }
}

/** store() or temporaryUrl() on an upload that was stored already, so its temporary file has gone. */
export class UploadAlreadyStoredError extends LiveError {
  override readonly name: string = 'UploadAlreadyStoredError'

  constructor(readonly path: string) {
    super(`This upload was stored already, at ${path}. Reset the property after storing it.`)
  }
}

/** The errors an upload came back with (`_uploadErrored`): the component re-renders with them on the property. */
export class UploadValidationError extends LiveError {
  override readonly name: string = 'UploadValidationError'
  override readonly kind: ErrorKind = 'Validation'
  override readonly status: number = 422
  readonly errorBag: string = 'default'

  constructor(readonly errors: Record<string, string[]>) {
    super('The upload failed.')
  }
}
