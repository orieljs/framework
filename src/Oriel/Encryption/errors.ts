import type { OrielError } from '@orieljs/contracts'

/**
 * Encryption errors use the 'Server' kind: Http's handler reports them and renders a generic 500 (the message is
 * shown only with app.debug), like Laravel's DecryptException/EncryptException/MissingAppKeyException.
 */
abstract class EncryptionFailure extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
}

export class DecryptError extends EncryptionFailure {
  override readonly name = 'DecryptError'
}

export class EncryptError extends EncryptionFailure {
  override readonly name = 'EncryptError'
}

export class MissingAppKeyError extends EncryptionFailure {
  override readonly name = 'MissingAppKeyError'
  constructor(message = 'No application encryption key has been specified.') {
    super(message)
  }
}

export class UnsupportedCipherError extends EncryptionFailure {
  override readonly name = 'UnsupportedCipherError'
  constructor() {
    super(
      'Unsupported cipher or incorrect key length. Supported ciphers are: aes-128-cbc, aes-256-cbc, aes-128-gcm, aes-256-gcm.',
    )
  }
}
